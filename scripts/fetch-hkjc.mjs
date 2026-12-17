/**
 * Fetch ~1 year of Mark Six results from HKJC GraphQL and save locally.
 * Usage: node scripts/fetch-hkjc.mjs
 */
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const OUT_DIR = path.join(ROOT, 'data')
const SRC_DATA = path.join(ROOT, 'src', 'data', 'hkjc-draws.json')
const PUBLIC_DATA = path.join(ROOT, 'public', 'data', 'hkjc-draws.json')

const HKJC_GRAPHQL = 'https://info.cld.hkjc.com/graphql/base/'

const QUERY = `fragment lotteryDrawsFragment on LotteryDraw {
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

function ymd(d) {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}${m}${day}`
}

function monthWindow(year, monthIndex) {
  const start = new Date(year, monthIndex, 1)
  const end = new Date(year, monthIndex + 1, 0)
  return { startDate: ymd(start), endDate: ymd(end), label: `${year}-${String(monthIndex + 1).padStart(2, '0')}` }
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms))
}

async function fetchMonth(startDate, endDate) {
  const res = await fetch(HKJC_GRAPHQL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Origin: 'https://bet.hkjc.com',
      Referer: 'https://bet.hkjc.com/',
    },
    body: JSON.stringify({
      operationName: 'marksixResult',
      variables: { startDate, endDate, drawType: 'All' },
      query: QUERY,
    }),
  })
  if (!res.ok) throw new Error(`HKJC ${res.status} for ${startDate}-${endDate}`)
  const json = await res.json()
  if (json.errors?.length) {
    throw new Error(json.errors.map((e) => e.message).join('; '))
  }
  return json.data?.lotteryDraws ?? []
}

function normalize(rawDraws) {
  return rawDraws
    .filter(
      (d) =>
        d.status === 'Result' &&
        d.drawResult?.drawnNo?.length === 6 &&
        d.drawResult.xDrawnNo != null,
    )
    .map((d) => {
      const dateMatch = String(d.drawDate).match(/^(\d{4}-\d{2}-\d{2})/)
      return {
        id: d.id,
        date: dateMatch ? dateMatch[1] : String(d.drawDate).slice(0, 10),
        numbers: [...d.drawResult.drawnNo].sort((a, b) => a - b),
        special: d.drawResult.xDrawnNo,
      }
    })
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
}

async function main() {
  const end = new Date()
  // Trailing ~1 year: start of the month 12 months ago through today
  const start = new Date(end.getFullYear(), end.getMonth() - 12, 1)

  const byId = new Map()
  const summaries = []

  for (
    let cursor = new Date(start.getFullYear(), start.getMonth(), 1);
    cursor <= end;
    cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1)
  ) {
    const { startDate, endDate, label } = monthWindow(cursor.getFullYear(), cursor.getMonth())
    const draws = await fetchMonth(startDate, endDate)
    summaries.push(`${label}: ${draws.length}`)
    for (const d of draws) {
      if (d?.id) byId.set(d.id, d)
    }
    await sleep(150)
  }

  const rawList = [...byId.values()].sort((a, b) =>
    String(b.drawDate).localeCompare(String(a.drawDate)),
  )
  const normalized = normalize(rawList)
  const fetchedAt = new Date().toISOString()

  const rawPayload = {
    fetchedAt,
    source: HKJC_GRAPHQL,
    page: 'https://bet.hkjc.com/ch/marksix/results',
    range: {
      from: ymd(start),
      to: ymd(end),
    },
    months: summaries,
    count: rawList.length,
    draws: rawList,
  }

  const normPayload = {
    fetchedAt,
    source: 'HKJC GraphQL marksixResult',
    page: 'https://bet.hkjc.com/ch/marksix/results',
    range: rawPayload.range,
    count: normalized.length,
    draws: normalized,
  }

  await mkdir(OUT_DIR, { recursive: true })
  await mkdir(path.dirname(SRC_DATA), { recursive: true })
  await mkdir(path.dirname(PUBLIC_DATA), { recursive: true })

  await writeFile(path.join(OUT_DIR, 'hkjc-draws-raw.json'), JSON.stringify(rawPayload, null, 2))
  await writeFile(path.join(OUT_DIR, 'hkjc-draws.json'), JSON.stringify(normPayload, null, 2))
  await writeFile(SRC_DATA, JSON.stringify(normPayload, null, 2))
  await writeFile(PUBLIC_DATA, JSON.stringify(normPayload, null, 2))

  console.log(summaries.join('\n'))
  console.log(`unique draws: ${rawList.length}`)
  console.log(`result draws: ${normalized.length}`)
  console.log(`wrote: data/hkjc-draws.json`)
  console.log(`wrote: data/hkjc-draws-raw.json`)
  console.log(`wrote: src/data/hkjc-draws.json`)
  console.log(`wrote: public/data/hkjc-draws.json`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
