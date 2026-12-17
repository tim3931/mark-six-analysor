import {
  analyzeFrequencies,
  analyzeFrequenciesInLastN,
  ballColor,
  checkPrize,
  randomPick,
  suggestFromHotCold,
  topHottest,
  type Draw,
  type PrizeTier,
} from './marksix'
import { mineAssociationRules, mineFrequentItemsets, mineStructuralPatterns } from './patterns'

export type StrategyId =
  | 'random'
  | 'hot10'
  | 'hot30'
  | 'hot300'
  | 'hotCold'
  | 'pairs'
  | 'association'
  | 'structural'

export interface StrategyInfo {
  id: StrategyId
  label: string
  blurb: string
}

export const STRATEGIES: StrategyInfo[] = [
  {
    id: 'random',
    label: '純隨機',
    blurb: '由 1–49 均勻抽出六個不重複號碼。頭獎賠率與任何單式注碼相同。',
  },
  {
    id: 'hot10',
    label: '熱號 · 近10期',
    blurb: '取先前 10 期出現次數最高的 6 個號碼（不足則用全部現有期數）。',
  },
  {
    id: 'hot30',
    label: '熱號 · 近30期',
    blurb: '取先前 30 期出現次數最高的 6 個號碼（不足則用全部現有期數）。',
  },
  {
    id: 'hot300',
    label: '熱號 · 近300期',
    blurb: '取先前 300 期出現次數最高的 6 個號碼（不足則用全部現有期數）。',
  },
  {
    id: 'hotCold',
    label: '冷熱各半',
    blurb: '由全部先前開獎取最熱三個 + 最冷三個號碼。',
  },
  {
    id: 'pairs',
    label: '熱門對子',
    blurb: '以先前開獎中共現最強的對子起盤，再用其餘熱號補至六個。',
  },
  {
    id: 'association',
    label: '關聯規則',
    blurb: '用先前開獎中高置信度的「若 A 則 B」規則起盤，再補至六個。',
  },
  {
    id: 'structural',
    label: '結構平衡',
    blurb: '對齊先前開獎常見的單雙與紅藍綠組合，再由中頻號碼填滿。',
  },
]

const TIER_ORDER: PrizeTier[] = [
  'first',
  'second',
  'third',
  'fourth',
  'fifth',
  'sixth',
  'seventh',
  'none',
]

export interface BacktestRow {
  strategy: StrategyId
  label: string
  trials: number
  firstPrize: number
  anyPrize: number
  avgMainMatches: number
  tierCounts: Record<PrizeTier, number>
}

export interface SuggestResult {
  numbers: number[]
  strategy: StrategyId
  label: string
}

/** Deterministic RNG so random-strategy backtests are stable across runs. */
function mulberry32(seed: number): () => number {
  let t = seed >>> 0
  return () => {
    t += 0x6d2b79f5
    let r = Math.imul(t ^ (t >>> 15), 1 | t)
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r)
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296
  }
}

function seededPick(seed: number, count = 6): number[] {
  const rnd = mulberry32(seed)
  const pool = Array.from({ length: 49 }, (_, i) => i + 1)
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rnd() * (i + 1))
    ;[pool[i], pool[j]] = [pool[j], pool[i]]
  }
  return pool.slice(0, count).sort((a, b) => a - b)
}

function hashSeed(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function fillToSix(seed: number[], pool: number[]): number[] {
  const out = [...new Set(seed.filter((n) => n >= 1 && n <= 49))]
  for (const n of pool) {
    if (out.length >= 6) break
    if (!out.includes(n)) out.push(n)
  }
  let cursor = 1
  while (out.length < 6 && cursor <= 49) {
    if (!out.includes(cursor)) out.push(cursor)
    cursor += 1
  }
  return out.slice(0, 6).sort((a, b) => a - b)
}

function hotWindowPick(prior: Draw[], n: number): number[] {
  const stats = analyzeFrequenciesInLastN(prior, n)
  const hot = topHottest(stats, 6).map((s) => s.number)
  return fillToSix(hot, topHottest(analyzeFrequencies(prior), 12).map((s) => s.number))
}

function pairsPick(prior: Draw[]): number[] {
  const { pairs } = mineFrequentItemsets(prior, { pairLimit: 5, tripleLimit: 0 })
  const seed = pairs[0]?.items ?? []
  const hot = topHottest(analyzeFrequencies(prior), 12).map((s) => s.number)
  return fillToSix(seed, hot)
}

function associationPick(prior: Draw[]): number[] {
  const rules = mineAssociationRules(prior, { limit: 8, minConfidence: 0.12, minSupport: 0.015 })
  const seed: number[] = []
  for (const rule of rules) {
    for (const n of [...rule.antecedent, ...rule.consequent]) {
      if (!seed.includes(n)) seed.push(n)
    }
    if (seed.length >= 6) break
  }
  const hot = topHottest(analyzeFrequencies(prior), 12).map((s) => s.number)
  return fillToSix(seed, hot)
}

function structuralPick(prior: Draw[]): number[] {
  const structural = mineStructuralPatterns(prior, 0)
  const targetOdd = (() => {
    const top = structural.oddEven[0]?.label
    if (!top) return 3
    const m = /^(\d+) 單/.exec(top)
    return m ? Number(m[1]) : 3
  })()
  const targetEven = 6 - targetOdd

  const targetColour = (() => {
    const top = structural.colours[0]?.label
    if (!top) return { red: 2, blue: 2, green: 2 }
    const m = /^(\d+)紅 · (\d+)藍 · (\d+)綠$/.exec(top)
    if (!m) return { red: 2, blue: 2, green: 2 }
    return { red: Number(m[1]), blue: Number(m[2]), green: Number(m[3]) }
  })()

  const stats = analyzeFrequencies(prior)
  const sorted = [...stats].sort((a, b) => a.count - b.count || a.number - b.number)
  const midBand = sorted.slice(Math.floor(sorted.length * 0.2), Math.ceil(sorted.length * 0.8))
  const pool = [...midBand].sort((a, b) => b.count - a.count || a.number - b.number)

  const picked: number[] = []
  let odds = 0
  let evens = 0
  const colours = { red: 0, blue: 0, green: 0 }

  const tryAdd = (n: number, soft: boolean) => {
    if (picked.includes(n) || picked.length >= 6) return false
    const isOdd = n % 2 !== 0
    const c = ballColor(n)
    if (!soft) {
      if (isOdd && odds >= targetOdd) return false
      if (!isOdd && evens >= targetEven) return false
      if (colours[c] >= targetColour[c]) return false
    }
    picked.push(n)
    if (isOdd) odds += 1
    else evens += 1
    colours[c] += 1
    return true
  }

  for (const s of pool) tryAdd(s.number, false)
  for (const s of topHottest(stats, 25)) tryAdd(s.number, true)
  for (let n = 1; n <= 49; n += 1) tryAdd(n, true)

  return picked.slice(0, 6).sort((a, b) => a - b)
}

/**
 * Form a six-number pick from prior draws only (no lookahead).
 * For `random`, pass a seed string for reproducibility; live suggest uses Math.random.
 */
export function pickWithStrategy(
  strategy: StrategyId,
  prior: Draw[],
  options: { seedKey?: string; liveRandom?: boolean } = {},
): number[] {
  if (!prior.length) {
    if (options.liveRandom) return randomPick()
    return seededPick(hashSeed(options.seedKey ?? 'empty'))
  }

  switch (strategy) {
    case 'random':
      if (options.liveRandom) return randomPick()
      return seededPick(hashSeed(options.seedKey ?? 'random'))
    case 'hot10':
      return hotWindowPick(prior, 10)
    case 'hot30':
      return hotWindowPick(prior, 30)
    case 'hot300':
      return hotWindowPick(prior, 300)
    case 'hotCold':
      return suggestFromHotCold(analyzeFrequencies(prior))
    case 'pairs':
      return pairsPick(prior)
    case 'association':
      return associationPick(prior)
    case 'structural':
      return structuralPick(prior)
    default:
      return randomPick()
  }
}

function emptyTiers(): Record<PrizeTier, number> {
  return {
    first: 0,
    second: 0,
    third: 0,
    fourth: 0,
    fifth: 0,
    sixth: 0,
    seventh: 0,
    none: 0,
  }
}

/**
 * Walk draws oldest→newest. For each draw after `minPrior`, pick using only
 * earlier draws, then score against that draw. Educational: expect ~0 first prizes.
 */
export function backtestStrategies(
  draws: Draw[],
  options: { minPrior?: number; strategies?: StrategyId[] } = {},
): BacktestRow[] {
  const minPrior = options.minPrior ?? 20
  const ids = options.strategies ?? STRATEGIES.map((s) => s.id)
  const ordered = [...draws].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))

  const accum = new Map<
    StrategyId,
    { trials: number; first: number; any: number; matchSum: number; tiers: Record<PrizeTier, number> }
  >()
  for (const id of ids) {
    accum.set(id, { trials: 0, first: 0, any: 0, matchSum: 0, tiers: emptyTiers() })
  }

  for (let i = minPrior; i < ordered.length; i += 1) {
    const prior = ordered.slice(0, i)
    const target = ordered[i]
    for (const id of ids) {
      const pick = pickWithStrategy(id, prior, { seedKey: `${id}:${target.id}` })
      const prize = checkPrize(pick, target)
      const row = accum.get(id)!
      row.trials += 1
      row.matchSum += prize.matches
      row.tiers[prize.tier] += 1
      if (prize.tier === 'first') row.first += 1
      if (prize.tier !== 'none') row.any += 1
    }
  }

  return ids.map((id) => {
    const info = STRATEGIES.find((s) => s.id === id)!
    const row = accum.get(id)!
    return {
      strategy: id,
      label: info.label,
      trials: row.trials,
      firstPrize: row.first,
      anyPrize: row.any,
      avgMainMatches: row.trials ? row.matchSum / row.trials : 0,
      tierCounts: row.tiers,
    }
  })
}

export function strategyLabel(id: StrategyId): string {
  return STRATEGIES.find((s) => s.id === id)?.label ?? id
}

export { TIER_ORDER }
