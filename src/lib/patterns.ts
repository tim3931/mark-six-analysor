import { ballColor, type BallColor, type Draw } from './marksix'

export type PatternWindowDays = 10 | 30 | 365 | 'all'

export interface ItemsetResult {
  items: number[]
  count: number
  support: number
}

export interface AssociationRule {
  antecedent: number[]
  consequent: number[]
  support: number
  confidence: number
  lift: number
  count: number
}

export interface NamedCount {
  label: string
  count: number
  share: number
}

export interface ConsecutivePair {
  a: number
  b: number
  count: number
  support: number
}

export interface LagPattern {
  number: number
  appearances: number
  reappearances: number
  rate: number
}

export interface StructuralPatterns {
  oddEven: NamedCount[]
  zones: NamedCount[]
  colours: NamedCount[]
  sumBands: NamedCount[]
  consecutive: ConsecutivePair[]
}

function pct(count: number, total: number): number {
  return total ? count / total : 0
}

function pairKey(a: number, b: number): string {
  return a < b ? `${a},${b}` : `${b},${a}`
}

function tripleKey(nums: number[]): string {
  return [...nums].sort((a, b) => a - b).join(',')
}

function parseKey(key: string): number[] {
  return key.split(',').map(Number)
}

/** All unordered pairs from a sorted 6-ball draw. */
function pairsOf(nums: number[]): [number, number][] {
  const out: [number, number][] = []
  for (let i = 0; i < nums.length; i += 1) {
    for (let j = i + 1; j < nums.length; j += 1) {
      out.push([nums[i], nums[j]])
    }
  }
  return out
}

/** All unordered triples from a sorted 6-ball draw. */
function triplesOf(nums: number[]): number[][] {
  const out: number[][] = []
  for (let i = 0; i < nums.length; i += 1) {
    for (let j = i + 1; j < nums.length; j += 1) {
      for (let k = j + 1; k < nums.length; k += 1) {
        out.push([nums[i], nums[j], nums[k]])
      }
    }
  }
  return out
}

/**
 * Frequent co-occurring number pairs (and optional triples) in main balls.
 * Support = draws containing the itemset / total draws. Descriptive only.
 */
export function mineFrequentItemsets(
  draws: Draw[],
  options: { pairLimit?: number; tripleLimit?: number; minSupport?: number } = {},
): { pairs: ItemsetResult[]; triples: ItemsetResult[]; drawCount: number } {
  const pairLimit = options.pairLimit ?? 15
  const tripleLimit = options.tripleLimit ?? 10
  const minSupport = options.minSupport ?? 0
  const n = draws.length
  const pairCounts = new Map<string, number>()
  const tripleCounts = new Map<string, number>()

  for (const draw of draws) {
    for (const [a, b] of pairsOf(draw.numbers)) {
      const key = pairKey(a, b)
      pairCounts.set(key, (pairCounts.get(key) ?? 0) + 1)
    }
    for (const t of triplesOf(draw.numbers)) {
      const key = tripleKey(t)
      tripleCounts.set(key, (tripleCounts.get(key) ?? 0) + 1)
    }
  }

  const toResults = (map: Map<string, number>, limit: number): ItemsetResult[] =>
    [...map.entries()]
      .map(([key, count]) => ({
        items: parseKey(key),
        count,
        support: pct(count, n),
      }))
      .filter((r) => r.support >= minSupport)
      .sort((a, b) => b.count - a.count || a.items[0] - b.items[0])
      .slice(0, limit)

  return {
    pairs: toResults(pairCounts, pairLimit),
    triples: toResults(tripleCounts, tripleLimit),
    drawCount: n,
  }
}

/**
 * Simple association rules from pair/triple co-occurrence.
 * Confidence = P(consequent | antecedent); lift = confidence / P(consequent).
 */
export function mineAssociationRules(
  draws: Draw[],
  options: { limit?: number; minConfidence?: number; minSupport?: number } = {},
): AssociationRule[] {
  const limit = options.limit ?? 12
  const minConfidence = options.minConfidence ?? 0.15
  const minSupport = options.minSupport ?? 0.02
  const n = draws.length
  if (!n) return []

  const single = Array.from({ length: 50 }, () => 0)
  const pairCounts = new Map<string, number>()
  const tripleCounts = new Map<string, number>()

  for (const draw of draws) {
    for (const num of draw.numbers) single[num] += 1
    for (const [a, b] of pairsOf(draw.numbers)) {
      const key = pairKey(a, b)
      pairCounts.set(key, (pairCounts.get(key) ?? 0) + 1)
    }
    for (const t of triplesOf(draw.numbers)) {
      const key = tripleKey(t)
      tripleCounts.set(key, (tripleCounts.get(key) ?? 0) + 1)
    }
  }

  const rules: AssociationRule[] = []

  for (const [key, count] of pairCounts) {
    const [a, b] = parseKey(key)
    const support = pct(count, n)
    if (support < minSupport) continue

    const confAB = single[a] ? count / single[a] : 0
    const confBA = single[b] ? count / single[b] : 0
    const pB = pct(single[b], n)
    const pA = pct(single[a], n)

    if (confAB >= minConfidence) {
      rules.push({
        antecedent: [a],
        consequent: [b],
        support,
        confidence: confAB,
        lift: pB ? confAB / pB : 0,
        count,
      })
    }
    if (confBA >= minConfidence) {
      rules.push({
        antecedent: [b],
        consequent: [a],
        support,
        confidence: confBA,
        lift: pA ? confBA / pA : 0,
        count,
      })
    }
  }

  for (const [key, count] of tripleCounts) {
    const items = parseKey(key)
    const support = pct(count, n)
    if (support < minSupport) continue

    for (let i = 0; i < 3; i += 1) {
      const consequent = [items[i]]
      const antecedent = items.filter((_, idx) => idx !== i)
      const antKey = pairKey(antecedent[0], antecedent[1])
      const antCount = pairCounts.get(antKey) ?? 0
      if (!antCount) continue
      const confidence = count / antCount
      if (confidence < minConfidence) continue
      const pCons = pct(single[consequent[0]], n)
      rules.push({
        antecedent,
        consequent,
        support,
        confidence,
        lift: pCons ? confidence / pCons : 0,
        count,
      })
    }
  }

  return rules
    .sort((a, b) => b.confidence - a.confidence || b.lift - a.lift || b.support - a.support)
    .slice(0, limit)
}

function oddEvenLabel(odds: number): string {
  return `${odds} 單 / ${6 - odds} 雙`
}

function zoneLabel(low: number): string {
  return `${low} 小 (1–24) / ${6 - low} 大`
}

function colourLabel(r: number, b: number, g: number): string {
  return `${r}紅 · ${b}藍 · ${g}綠`
}

const SUM_BANDS: { label: string; min: number; max: number }[] = [
  { label: '100以下', min: 0, max: 99 },
  { label: '100–129', min: 100, max: 129 },
  { label: '130–159', min: 130, max: 159 },
  { label: '160–189', min: 160, max: 189 },
  { label: '190以上', min: 190, max: 999 },
]

/**
 * Structural draw patterns: odd/even mix, high/low zones, RGB mix,
 * consecutive pairs, and main-number sum bands.
 */
export function mineStructuralPatterns(draws: Draw[], consecutiveLimit = 12): StructuralPatterns {
  const n = draws.length
  const oddEven = new Map<string, number>()
  const zones = new Map<string, number>()
  const colours = new Map<string, number>()
  const sumBands = new Map<string, number>()
  const consecutive = new Map<string, number>()

  for (const band of SUM_BANDS) sumBands.set(band.label, 0)

  for (const draw of draws) {
    let odds = 0
    let low = 0
    const colorCount: Record<BallColor, number> = { red: 0, blue: 0, green: 0 }
    let sum = 0
    const sorted = [...draw.numbers].sort((a, b) => a - b)

    for (const num of sorted) {
      if (num % 2 !== 0) odds += 1
      if (num <= 24) low += 1
      colorCount[ballColor(num)] += 1
      sum += num
    }

    const oe = oddEvenLabel(odds)
    oddEven.set(oe, (oddEven.get(oe) ?? 0) + 1)

    const zn = zoneLabel(low)
    zones.set(zn, (zones.get(zn) ?? 0) + 1)

    const cl = colourLabel(colorCount.red, colorCount.blue, colorCount.green)
    colours.set(cl, (colours.get(cl) ?? 0) + 1)

    const band = SUM_BANDS.find((b) => sum >= b.min && sum <= b.max)
    if (band) sumBands.set(band.label, (sumBands.get(band.label) ?? 0) + 1)

    for (let i = 0; i < sorted.length - 1; i += 1) {
      if (sorted[i + 1] === sorted[i] + 1) {
        const key = pairKey(sorted[i], sorted[i + 1])
        consecutive.set(key, (consecutive.get(key) ?? 0) + 1)
      }
    }
  }

  const toNamed = (map: Map<string, number>, preserveOrder?: string[]): NamedCount[] => {
    const entries = preserveOrder
      ? preserveOrder.map((label) => [label, map.get(label) ?? 0] as const)
      : [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    return entries.map(([label, count]) => ({
      label,
      count,
      share: pct(count, n),
    }))
  }

  return {
    oddEven: toNamed(oddEven),
    zones: toNamed(zones),
    colours: toNamed(colours).slice(0, 10),
    sumBands: toNamed(sumBands, SUM_BANDS.map((b) => b.label)),
    consecutive: [...consecutive.entries()]
      .map(([key, count]) => {
        const [a, b] = parseKey(key)
        return { a, b, count, support: pct(count, n) }
      })
      .sort((x, y) => y.count - x.count || x.a - y.a)
      .slice(0, consecutiveLimit),
  }
}

/**
 * Lag / reappearance: after a number appears in a draw, how often it shows
 * again in any of the next `lag` draws (chronological order).
 * Draws are sorted oldest→newest for scanning.
 */
export function mineLagPatterns(
  draws: Draw[],
  lag = 5,
  limit = 15,
): { patterns: LagPattern[]; lag: number; drawCount: number } {
  if (!draws.length) return { patterns: [], lag, drawCount: 0 }

  const ordered = [...draws].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
  const appearances = Array.from({ length: 50 }, () => 0)
  const reappearances = Array.from({ length: 50 }, () => 0)

  for (let i = 0; i < ordered.length; i += 1) {
    const seen = new Set(ordered[i].numbers)
    for (const num of seen) {
      appearances[num] += 1
      let found = false
      for (let j = i + 1; j <= i + lag && j < ordered.length; j += 1) {
        if (ordered[j].numbers.includes(num)) {
          found = true
          break
        }
      }
      if (found) reappearances[num] += 1
    }
  }

  const patterns: LagPattern[] = []
  for (let num = 1; num <= 49; num += 1) {
    if (!appearances[num]) continue
    patterns.push({
      number: num,
      appearances: appearances[num],
      reappearances: reappearances[num],
      rate: reappearances[num] / appearances[num],
    })
  }

  patterns.sort((a, b) => b.rate - a.rate || b.reappearances - a.reappearances || a.number - b.number)

  return {
    patterns: patterns.slice(0, limit),
    lag,
    drawCount: ordered.length,
  }
}

export function formatPct(value: number, digits = 1): string {
  return `${(value * 100).toFixed(digits)}%`
}
