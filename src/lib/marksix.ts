export type BallColor = 'red' | 'blue' | 'green'

export interface Draw {
  id: string
  date: string
  numbers: number[]
  special: number
}

export interface NumberStats {
  number: number
  count: number
  specialCount: number
  color: BallColor
  zodiac: string
  lastSeen: number | null
}

export type PrizeTier =
  | 'first'
  | 'second'
  | 'third'
  | 'fourth'
  | 'fifth'
  | 'sixth'
  | 'seventh'
  | 'none'

const RED = new Set([1, 2, 7, 8, 12, 13, 18, 19, 23, 24, 29, 30, 34, 35, 40, 45, 46])
const BLUE = new Set([3, 4, 9, 10, 14, 15, 20, 25, 26, 31, 36, 37, 41, 42, 47, 48])

/** Horse-year (2026) zodiac order: current year animal first, then backward. */
const ZODIAC_2026 = [
  '馬',
  '蛇',
  '龍',
  '兔',
  '虎',
  '牛',
  '鼠',
  '豬',
  '狗',
  '雞',
  '猴',
  '羊',
] as const

export const ZODIAC_LABELS: Record<string, string> = {
  馬: '馬',
  蛇: '蛇',
  龍: '龍',
  兔: '兔',
  虎: '虎',
  牛: '牛',
  鼠: '鼠',
  豬: '豬',
  狗: '狗',
  雞: '雞',
  猴: '猴',
  羊: '羊',
}

export function ballColor(n: number): BallColor {
  if (RED.has(n)) return 'red'
  if (BLUE.has(n)) return 'blue'
  return 'green'
}

export function zodiacOf(n: number): string {
  return ZODIAC_2026[(n - 1) % 12]
}

export function combinations(n: number, r: number): number {
  if (r < 0 || r > n) return 0
  if (r === 0 || r === n) return 1
  r = Math.min(r, n - r)
  let result = 1
  for (let i = 1; i <= r; i += 1) {
    result = (result * (n - r + i)) / i
  }
  return Math.round(result)
}

/** Standard Mark Six single ticket odds (6 from 49). */
export const SINGLE_TICKET_COMBINATIONS = combinations(49, 6)

export function bankerBetCombinations(bankers: number, selections: number): number {
  const remaining = selections - bankers
  const pool = 49 - bankers
  if (remaining < 0 || remaining > pool) return 0
  return combinations(pool, remaining)
}

/** Latest draw date in the set (YYYY-MM-DD), or null if empty. */
export function getLatestDrawDate(draws: Draw[]): string | null {
  if (!draws.length) return null
  let latest = draws[0].date
  for (let i = 1; i < draws.length; i += 1) {
    if (draws[i].date > latest) latest = draws[i].date
  }
  return latest
}

/** Subtract calendar days from a YYYY-MM-DD date string. */
export function subtractDays(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T12:00:00`)
  d.setDate(d.getDate() - days)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/**
 * Draws on or after (referenceDate − days), up to referenceDate inclusive.
 * Defaults referenceDate to the most recent draw date in the set.
 */
export function filterDrawsByDays(
  draws: Draw[],
  days: number,
  referenceDate?: string | null,
): Draw[] {
  const ref = referenceDate ?? getLatestDrawDate(draws)
  if (!ref || days <= 0) return []
  const from = subtractDays(ref, days)
  return draws.filter((d) => d.date >= from && d.date <= ref)
}

/** Most recent `n` draws (newest first). If fewer than `n` exist, returns all. */
export function filterDrawsByLastN(draws: Draw[], n: number): Draw[] {
  if (n <= 0 || !draws.length) return []
  const sorted = [...draws].sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1
    return a.id.localeCompare(b.id)
  })
  return sorted.slice(0, Math.min(n, sorted.length))
}

export function analyzeFrequencies(draws: Draw[]): NumberStats[] {
  const counts = Array.from({ length: 50 }, () => ({ count: 0, specialCount: 0, lastSeen: null as number | null }))

  draws.forEach((draw, index) => {
    draw.numbers.forEach((n) => {
      counts[n].count += 1
      counts[n].lastSeen = index
    })
    counts[draw.special].specialCount += 1
    if (counts[draw.special].lastSeen === null) {
      counts[draw.special].lastSeen = index
    }
  })

  return Array.from({ length: 49 }, (_, i) => {
    const number = i + 1
    const lastIndex = counts[number].lastSeen
    return {
      number,
      count: counts[number].count,
      specialCount: counts[number].specialCount,
      color: ballColor(number),
      zodiac: zodiacOf(number),
      lastSeen: lastIndex === null ? null : draws.length - 1 - lastIndex,
    }
  })
}

/** Frequency analysis for draws within the last `days` from the reference (or latest) draw date. */
export function analyzeFrequenciesInWindow(
  draws: Draw[],
  days: number,
  referenceDate?: string | null,
): NumberStats[] {
  return analyzeFrequencies(filterDrawsByDays(draws, days, referenceDate))
}

/** Frequency analysis over the most recent `n` draws (or all if fewer exist). */
export function analyzeFrequenciesInLastN(draws: Draw[], n: number): NumberStats[] {
  return analyzeFrequencies(filterDrawsByLastN(draws, n))
}

export function topHottest(stats: NumberStats[], limit = 10): NumberStats[] {
  return [...stats].sort((a, b) => b.count - a.count || a.number - b.number).slice(0, limit)
}

export function topColdest(stats: NumberStats[], limit = 10): NumberStats[] {
  return [...stats].sort((a, b) => a.count - b.count || a.number - b.number).slice(0, limit)
}

export function patternSummary(draws: Draw[]) {
  let odd = 0
  let even = 0
  let low = 0
  let high = 0
  let sum = 0
  const colorHits = { red: 0, blue: 0, green: 0 }

  draws.forEach((draw) => {
    draw.numbers.forEach((n) => {
      if (n % 2 === 0) even += 1
      else odd += 1
      if (n <= 24) low += 1
      else high += 1
      sum += n
      colorHits[ballColor(n)] += 1
    })
  })

  const totalBalls = draws.length * 6
  return {
    odd,
    even,
    low,
    high,
    avgSum: draws.length ? sum / draws.length : 0,
    colorHits,
    totalBalls,
  }
}

export function checkPrize(picked: number[], draw: Draw): {
  tier: PrizeTier
  matches: number
  specialHit: boolean
  label: string
} {
  const set = new Set(draw.numbers)
  const matches = picked.filter((n) => set.has(n)).length
  const specialHit = picked.includes(draw.special)

  let tier: PrizeTier = 'none'
  let label = '未中獎'

  if (matches === 6) {
    tier = 'first'
    label = '頭獎 — 中6個正選'
  } else if (matches === 5 && specialHit) {
    tier = 'second'
    label = '二等獎 — 中5個正選 + 特別號碼'
  } else if (matches === 5) {
    tier = 'third'
    label = '三等獎 — 中5個正選'
  } else if (matches === 4 && specialHit) {
    tier = 'fourth'
    label = '四等獎 — 中4個正選 + 特別號碼'
  } else if (matches === 4) {
    tier = 'fifth'
    label = '五等獎 — 中4個正選'
  } else if (matches === 3 && specialHit) {
    tier = 'sixth'
    label = '六等獎 — 中3個正選 + 特別號碼'
  } else if (matches === 3) {
    tier = 'seventh'
    label = '七等獎 — 中3個正選'
  }

  return { tier, matches, specialHit, label }
}

export function parseDrawLines(text: string): { draws: Draw[]; errors: string[] } {
  const draws: Draw[] = []
  const errors: string[] = []
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)

  lines.forEach((line, i) => {
    const parts = line.split(/[\s,|/;-]+/).filter(Boolean)
    if (parts.length < 7) {
      errors.push(`第 ${i + 1} 行：需要日期 + 6 個正選 + 特別號碼`)
      return
    }

    let date = parts[0]
    let nums: number[]
    if (/^\d{4}-\d{2}-\d{2}$/.test(parts[0]) || /^\d{8}$/.test(parts[0])) {
      nums = parts.slice(1, 8).map(Number)
    } else if (parts.length >= 8 && !Number.isNaN(Number(parts[0]))) {
      date = `draw-${i + 1}`
      nums = parts.slice(0, 7).map(Number)
    } else {
      date = parts[0]
      nums = parts.slice(1, 8).map(Number)
    }

    if (nums.some((n) => !Number.isInteger(n) || n < 1 || n > 49)) {
      errors.push(`第 ${i + 1} 行：號碼須為 1–49 的整數`)
      return
    }

    const main = nums.slice(0, 6)
    const special = nums[6]
    if (new Set([...main, special]).size !== 7) {
      errors.push(`第 ${i + 1} 行：號碼重複`)
      return
    }

    draws.push({
      id: `${date}-${i}`,
      date,
      numbers: [...main].sort((a, b) => a - b),
      special,
    })
  })

  return { draws, errors }
}

export function randomPick(count = 6): number[] {
  const pool = Array.from({ length: 49 }, (_, i) => i + 1)
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[pool[i], pool[j]] = [pool[j], pool[i]]
  }
  return pool.slice(0, count).sort((a, b) => a - b)
}

export function suggestFromHotCold(
  stats: NumberStats[],
  hotCount = 3,
  coldCount = 3,
): number[] {
  const byFreq = [...stats].sort((a, b) => b.count - a.count || a.number - b.number)
  const hot = byFreq.slice(0, hotCount).map((s) => s.number)
  const cold = byFreq.slice(-coldCount).map((s) => s.number)
  const merged = [...new Set([...hot, ...cold])]
  while (merged.length < 6) {
    const n = Math.floor(Math.random() * 49) + 1
    if (!merged.includes(n)) merged.push(n)
  }
  return merged.slice(0, 6).sort((a, b) => a - b)
}
