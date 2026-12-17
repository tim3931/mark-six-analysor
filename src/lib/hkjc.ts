import type { Draw } from './marksix'
import localYearData from '../data/hkjc-draws.json'

const HKJC_GRAPHQL = 'https://info.cld.hkjc.com/graphql/base/'

/** Verbatim HKJC allowlisted query (must match site JS). */
const MARKSIX_RESULT_QUERY = `fragment lotteryDrawsFragment on LotteryDraw {
  id
  year
  no
  openDate
  closeDate
  drawDate
  status
  snowballCode
  snowballName_en
  snowballName_ch
  lotteryPool {
    sell
    status
    totalInvestment
    jackpot
    unitBet
    estimatedPrize
    derivedFirstPrizeDiv
    lotteryPrizes {
      type
      winningUnit
      dividend
    }
  }
  drawResult {
    drawnNo
    xDrawnNo
  }
}

query marksixResult($lastNDraw: Int, $startDate: String, $endDate: String, $drawType: LotteryDrawType) {
  lotteryDraws(
    lastNDraw: $lastNDraw
    startDate: $startDate
    endDate: $endDate
    drawType: $drawType
  ) {
    ...lotteryDrawsFragment
  }
}`

interface HkjcLotteryDraw {
  id: string
  year: string
  no: number
  drawDate: string
  status: string
  drawResult?: {
    drawnNo?: number[] | null
    xDrawnNo?: number | null
  } | null
}

interface HkjcResponse {
  data?: {
    lotteryDraws?: HkjcLotteryDraw[] | null
  } | null
  errors?: { message: string }[]
}

interface LocalDrawFile {
  fetchedAt?: string
  count?: number
  draws: Draw[]
}

function formatDrawDate(raw: string): string {
  const m = raw.match(/^(\d{4}-\d{2}-\d{2})/)
  return m ? m[1] : raw.slice(0, 10)
}

function ymd(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}${m}${day}`
}

function monthWindowsTrailingYear(end = new Date()): { startDate: string; endDate: string; label: string }[] {
  const start = new Date(end.getFullYear(), end.getMonth() - 12, 1)
  const windows = []
  for (
    let cursor = new Date(start.getFullYear(), start.getMonth(), 1);
    cursor <= end;
    cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1)
  ) {
    const monthStart = new Date(cursor.getFullYear(), cursor.getMonth(), 1)
    const monthEnd = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0)
    windows.push({
      startDate: ymd(monthStart),
      endDate: ymd(monthEnd),
      label: `${monthStart.getFullYear()}-${String(monthStart.getMonth() + 1).padStart(2, '0')}`,
    })
  }
  return windows
}

export function mapHkjcDraws(raw: HkjcLotteryDraw[]): Draw[] {
  return raw
    .filter((d) => d.status === 'Result' && d.drawResult?.drawnNo?.length === 6 && d.drawResult.xDrawnNo != null)
    .map((d) => {
      const numbers = [...d.drawResult!.drawnNo!].sort((a, b) => a - b)
      const special = d.drawResult!.xDrawnNo!
      return {
        id: d.id,
        date: formatDrawDate(d.drawDate),
        numbers,
        special,
      }
    })
}

async function postHkjc(variables: Record<string, unknown>): Promise<HkjcLotteryDraw[]> {
  const res = await fetch(HKJC_GRAPHQL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      operationName: 'marksixResult',
      variables,
      query: MARKSIX_RESULT_QUERY,
    }),
  })

  if (!res.ok) {
    throw new Error(`馬會請求失敗（${res.status}）`)
  }

  const json = (await res.json()) as HkjcResponse
  if (json.errors?.length) {
    throw new Error(json.errors.map((e) => e.message).join('; '))
  }

  const list = json.data?.lotteryDraws
  if (!list) {
    throw new Error('馬會未回傳開獎資料（查詢可能已變更）。')
  }

  return list
}

/** Recent draws only (HKJC caps lastNDraw around ~58). */
export async function fetchHkjcDraws(lastNDraw = 50): Promise<Draw[]> {
  const list = await postHkjc({ lastNDraw, drawType: 'All' })
  const draws = mapHkjcDraws(list)
  if (!draws.length) {
    throw new Error('馬會有回傳開獎，但尚未有完整結果。')
  }
  return draws
}

/**
 * ~1 year of results via monthly windows (date-range queries fail if the span is too large).
 */
export async function fetchHkjcYearDraws(): Promise<Draw[]> {
  const byId = new Map<string, Draw>()

  for (const window of monthWindowsTrailingYear()) {
    const list = await postHkjc({
      startDate: window.startDate,
      endDate: window.endDate,
      drawType: 'All',
    })
    for (const draw of mapHkjcDraws(list)) {
      byId.set(draw.id, draw)
    }
  }

  const draws = [...byId.values()].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
  if (!draws.length) {
    throw new Error('近一年沒有回傳任何開獎。')
  }
  return draws
}

/** Bundled snapshot written by `npm run fetch:hkjc`. */
export function getLocalYearDraws(): Draw[] {
  const file = localYearData as LocalDrawFile
  return Array.isArray(file.draws) ? file.draws : []
}

export function getLocalYearMeta(): { fetchedAt?: string; count: number } {
  const file = localYearData as LocalDrawFile
  return {
    fetchedAt: file.fetchedAt,
    count: file.draws?.length ?? 0,
  }
}
