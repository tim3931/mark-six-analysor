import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react'
import { fetchHkjcYearDraws, getLocalYearDraws, getLocalYearMeta } from './lib/hkjc'
import {
  analyzeFrequencies,
  analyzeFrequenciesInLastN,
  bankerBetCombinations,
  ballColor,
  checkPrize,
  filterDrawsByDays,
  filterDrawsByLastN,
  getLatestDrawDate,
  parseDrawLines,
  patternSummary,
  randomPick,
  suggestFromHotCold,
  topColdest,
  topHottest,
  SINGLE_TICKET_COMBINATIONS,
  ZODIAC_LABELS,
  type Draw,
} from './lib/marksix'
import {
  formatPct,
  mineAssociationRules,
  mineFrequentItemsets,
  mineLagPatterns,
  mineStructuralPatterns,
  type PatternWindowDays,
} from './lib/patterns'
import {
  STRATEGIES,
  backtestStrategies,
  pickWithStrategy,
  type StrategyId,
} from './lib/strategies'
import './App.css'

type DataSource = 'loading' | 'live' | 'local' | 'import' | 'empty'
type AppView = 'overview' | 'patterns' | 'strategies'

const LOCAL_YEAR = getLocalYearDraws()
const LOCAL_META = getLocalYearMeta()
const INITIAL_DRAWS = LOCAL_YEAR
const INITIAL_SOURCE: DataSource = LOCAL_YEAR.length ? 'local' : 'empty'

const WINDOW_OPTIONS: { id: PatternWindowDays; label: string }[] = [
  { id: 10, label: '近10日' },
  { id: 30, label: '近30日' },
  { id: 365, label: '近一年' },
  { id: 'all', label: '全部已載入' },
]

function viewFromHash(): AppView {
  const hash = window.location.hash.replace('#', '')
  if (hash === 'patterns') return 'patterns'
  if (hash === 'strategies' || hash === 'first-prize') return 'strategies'
  return 'overview'
}

function Ball({ n, special = false }: { n: number; special?: boolean }) {
  return (
    <span className={`ball ball-${ballColor(n)}${special ? ' ball-special' : ''}`} title={`${n}`}>
      {n}
    </span>
  )
}

function toggleNumber(list: number[], n: number, max = 6): number[] {
  if (list.includes(n)) return list.filter((x) => x !== n)
  if (list.length >= max) return list
  return [...list, n].sort((a, b) => a - b)
}

export default function App() {
  const [draws, setDraws] = useState<Draw[]>(INITIAL_DRAWS)
  const [source, setSource] = useState<DataSource>(INITIAL_SOURCE)
  const [liveError, setLiveError] = useState('')
  const [loadingLive, setLoadingLive] = useState(false)
  const [importText, setImportText] = useState('')
  const [importMsg, setImportMsg] = useState(
    LOCAL_YEAR.length
      ? `使用本地年度檔：${LOCAL_META.count} 期${LOCAL_META.fetchedAt ? `（擷取於 ${LOCAL_META.fetchedAt.slice(0, 10)}）` : ''}。`
      : '',
  )
  const [picked, setPicked] = useState<number[]>([])
  const [checkDrawId, setCheckDrawId] = useState(INITIAL_DRAWS[0]?.id ?? '')
  const [bankers, setBankers] = useState(0)
  const [selections, setSelections] = useState(6)
  const [view, setView] = useState<AppView>(() =>
    typeof window !== 'undefined' ? viewFromHash() : 'overview',
  )
  const [patternWindow, setPatternWindow] = useState<PatternWindowDays>('all')
  const [suggestStrategy, setSuggestStrategy] = useState<StrategyId>('hotCold')

  useEffect(() => {
    const onHash = () => setView(viewFromHash())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  const goView = useCallback((next: AppView) => {
    setView(next)
    const hash = next === 'overview' ? '' : next
    const target = hash ? `#${hash}` : '#'
    if (window.location.hash !== target && !(next === 'overview' && !window.location.hash)) {
      window.location.hash = hash
    }
  }, [])

  const applyDraws = useCallback((next: Draw[], nextSource: DataSource) => {
    setDraws(next)
    setSource(nextSource)
    setCheckDrawId(next[0]?.id ?? '')
  }, [])

  const loadLive = useCallback(async () => {
    setLoadingLive(true)
    setLiveError('')
    try {
      const live = await fetchHkjcYearDraws()
      applyDraws(live, 'live')
      setImportMsg(`已由馬會載入 ${live.length} 期（約一年）。可再執行 npm run fetch:hkjc 儲存至本地。`)
    } catch (err) {
      const message = err instanceof Error ? err.message : '無法擷取馬會資料。'
      setLiveError(message)
      if (LOCAL_YEAR.length) {
        applyDraws(LOCAL_YEAR, 'local')
        setImportMsg(`即時擷取失敗 — 改用本地年度檔（${LOCAL_YEAR.length} 期）。${message}`)
      } else {
        setImportMsg(`即時擷取失敗 — 保留現有資料。${message}`)
      }
    } finally {
      setLoadingLive(false)
    }
  }, [applyDraws])

  const latestDrawDate = useMemo(() => getLatestDrawDate(draws), [draws])
  const stats = useMemo(() => analyzeFrequencies(draws), [draws])
  const patterns = useMemo(() => patternSummary(draws), [draws])

  const hotWindows = useMemo(() => {
    const defs = [
      { n: 10, label: '近10期' },
      { n: 30, label: '近30期' },
      { n: 300, label: '近300期' },
    ] as const
    return defs.map((w) => {
      const filtered = filterDrawsByLastN(draws, w.n)
      return {
        ...w,
        drawCount: filtered.length,
        hot: topHottest(analyzeFrequenciesInLastN(draws, w.n), 10),
      }
    })
  }, [draws])

  const patternDraws = useMemo(() => {
    if (patternWindow === 'all') return draws
    return filterDrawsByDays(draws, patternWindow, latestDrawDate)
  }, [draws, patternWindow, latestDrawDate])

  const itemsets = useMemo(
    () => mineFrequentItemsets(patternDraws, { pairLimit: 12, tripleLimit: 8 }),
    [patternDraws],
  )
  const assocRules = useMemo(
    () => mineAssociationRules(patternDraws, { limit: 12, minConfidence: 0.15, minSupport: 0.02 }),
    [patternDraws],
  )
  const structural = useMemo(() => mineStructuralPatterns(patternDraws), [patternDraws])
  const lagPatterns = useMemo(() => mineLagPatterns(patternDraws, 5, 12), [patternDraws])

  const backtests = useMemo(() => backtestStrategies(draws, { minPrior: 20 }), [draws])

  const coldWindows = useMemo(() => {
    const defs = [
      { n: 10, label: '近10期' },
      { n: 30, label: '近30期' },
      { n: 300, label: '近300期' },
    ] as const
    return defs.map((w) => {
      const filtered = filterDrawsByLastN(draws, w.n)
      return {
        ...w,
        drawCount: filtered.length,
        cold: topColdest(analyzeFrequenciesInLastN(draws, w.n), 10),
      }
    })
  }, [draws])
  const maxCount = Math.max(1, ...stats.map((s) => s.count))
  const checkDraw = draws.find((d) => d.id === checkDrawId) ?? draws[0]
  const prize = picked.length === 6 && checkDraw ? checkPrize(picked, checkDraw) : null
  const comboCount = bankerBetCombinations(bankers, selections)
  const unitCost = 10
  const betCost = comboCount * unitCost

  const sourceLabel =
    source === 'live'
      ? '馬會即時（約一年）'
      : source === 'local'
        ? `本地年度檔（${LOCAL_META.count} 期）`
        : source === 'import'
          ? '貼上匯入'
          : source === 'loading'
            ? '正在載入馬會…'
            : '尚未載入開獎'

  function handleImport() {
    const { draws: parsed, errors } = parseDrawLines(importText)
    if (!parsed.length) {
      setImportMsg(errors[0] ?? '找不到有效開獎紀錄。')
      return
    }
    applyDraws(parsed, 'import')
    setImportMsg(
      `已載入 ${parsed.length} 期。${errors.length ? ` 略過 ${errors.length} 行。` : ''}`,
    )
  }

  function suggestWithStrategy() {
    setPicked(pickWithStrategy(suggestStrategy, draws, { liveRandom: true }))
  }

  return (
    <div className="page">
      <div className="glow glow-a" aria-hidden />
      <div className="glow glow-b" aria-hidden />

      <header className="hero">
        <p className="brand">Mark Six Analysor</p>
        <h1>揀號之前，先睇盤勢。</h1>
        <p className="lede">
          香港六合彩出現次數、形態、賠率與核對彩票 — 預設使用本地約一年馬會開獎快照，亦可即時更新。
        </p>
        <p className="source-line">
          資料來源：<strong>{sourceLabel}</strong>
          {liveError ? <span className="source-error"> · {liveError}</span> : null}
        </p>
        <div className="hero-cta">
          <button type="button" className="btn primary" onClick={() => goView('overview')}>
            睇冷熱號
          </button>
          <button type="button" className="btn ghost" onClick={() => goView('patterns')}>
            形態與規則
          </button>
          <button type="button" className="btn ghost" onClick={() => goView('strategies')}>
            頭獎策略
          </button>
          <button type="button" className="btn ghost" onClick={() => void loadLive()} disabled={loadingLive}>
            {loadingLive ? '擷取中…' : '由馬會更新約一年'}
          </button>
        </div>
        <nav className="view-tabs" aria-label="應用分頁">
          <button
            type="button"
            className={`view-tab${view === 'overview' ? ' on' : ''}`}
            onClick={() => goView('overview')}
          >
            總覽
          </button>
          <button
            type="button"
            className={`view-tab${view === 'patterns' ? ' on' : ''}`}
            onClick={() => goView('patterns')}
          >
            形態
          </button>
          <button
            type="button"
            className={`view-tab${view === 'strategies' ? ' on' : ''}`}
            onClick={() => goView('strategies')}
          >
            策略對比頭獎
          </button>
        </nav>
        <div className="hero-balls" aria-hidden>
          {[8, 16, 23, 31, 40, 47].map((n, i) => (
            <span key={n} className={`ball ball-${ballColor(n)} float`} style={{ animationDelay: `${i * 0.12}s` }}>
              {n}
            </span>
          ))}
        </div>
      </header>

      <main>
        {view === 'overview' && (
          <>
            <section className="panel" id="frequency">
              <div className="section-head">
                <h2>號碼出現次數</h2>
                <p>
                  根據 {draws.length} 期（{sourceLabel}）。
                  {source === 'local' ? ' 已由 data/hkjc-draws.json 載入。' : ''}
                  {source === 'live' ? ' 剛從馬會 GraphQL 即時擷取。' : ''}
                </p>
              </div>

              <div className="freq-grid">
                {stats.map((s) => (
                  <button
                    key={s.number}
                    type="button"
                    className={`freq-cell ball-${s.color}`}
                    style={{ '--h': `${(s.count / maxCount) * 100}%` } as CSSProperties}
                    onClick={() => setPicked((p) => toggleNumber(p, s.number))}
                    title={`${s.number} · 出現 ${s.count} 次 · ${ZODIAC_LABELS[s.zodiac]}`}
                  >
                    <span className="freq-bar" />
                    <span className="freq-n">{s.number}</span>
                    <span className="freq-c">{s.count}</span>
                  </button>
                ))}
              </div>

              <div className="split split-hot-cold">
                <div>
                  <h3>熱號</h3>
                  <p className="window-note">
                    {draws.length
                      ? '以最近開獎為準（由新至舊）。若不足視窗期數，則使用全部現有紀錄。'
                      : '請先載入開獎紀錄，以顯示熱號視窗。'}
                  </p>
                  <div className="hot-windows">
                    {hotWindows.map((w) => (
                      <div key={w.n} className="hot-window">
                        <h4>
                          {w.label}
                          <span className="window-meta">
                            {w.drawCount < w.n ? `現有 ${w.drawCount} 期` : `${w.drawCount} 期`}
                          </span>
                        </h4>
                        <div className="pill-row">
                          {w.hot.length ? (
                            w.hot.map((s) => (
                              <span key={s.number} className="stat-chip">
                                <Ball n={s.number} /> ×{s.count}
                              </span>
                            ))
                          ) : (
                            <span className="muted">此視窗沒有開獎紀錄</span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
                <div>
                  <h3>冷號</h3>
                  <p className="window-note">
                    {draws.length
                      ? '以最近開獎為準（由新至舊）。若不足視窗期數，則使用全部現有紀錄。'
                      : '請先載入開獎紀錄，以顯示冷號視窗。'}
                  </p>
                  <div className="hot-windows">
                    {coldWindows.map((w) => (
                      <div key={w.n} className="hot-window">
                        <h4>
                          {w.label}
                          <span className="window-meta">
                            {w.drawCount < w.n ? `現有 ${w.drawCount} 期` : `${w.drawCount} 期`}
                          </span>
                        </h4>
                        <div className="pill-row">
                          {w.cold.length ? (
                            w.cold.map((s) => (
                              <span key={s.number} className="stat-chip">
                                <Ball n={s.number} /> ×{s.count}
                              </span>
                            ))
                          ) : (
                            <span className="muted">此視窗沒有開獎紀錄</span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="actions">
                <button type="button" className="btn primary" onClick={() => setPicked(suggestFromHotCold(stats))}>
                  建議冷熱各半六個
                </button>
                <button type="button" className="btn ghost" onClick={() => setPicked(randomPick())}>
                  隨機六個
                </button>
                <button type="button" className="btn ghost" onClick={() => goView('strategies')}>
                  比較揀號策略
                </button>
              </div>
            </section>

            <section className="panel">
              <div className="section-head">
                <h2>形態速覽</h2>
                <p>
                  只統計正選號碼的單雙、大小與波色分佈。{' '}
                  <button type="button" className="text-link" onClick={() => goView('patterns')}>
                    開啟完整形態挖掘 →
                  </button>
                </p>
              </div>
              <div className="metrics">
                <div className="metric">
                  <span className="metric-label">單 / 雙</span>
                  <strong>
                    {patterns.odd} / {patterns.even}
                  </strong>
                </div>
                <div className="metric">
                  <span className="metric-label">小（1–24）/ 大</span>
                  <strong>
                    {patterns.low} / {patterns.high}
                  </strong>
                </div>
                <div className="metric">
                  <span className="metric-label">平均總和</span>
                  <strong>{patterns.avgSum.toFixed(1)}</strong>
                </div>
                <div className="metric">
                  <span className="metric-label">紅 / 藍 / 綠</span>
                  <strong>
                    {patterns.colorHits.red} / {patterns.colorHits.blue} / {patterns.colorHits.green}
                  </strong>
                </div>
              </div>
            </section>

            <section className="panel" id="check">
              <div className="section-head">
                <h2>核對彩票</h2>
                <p>揀六個號碼，再對比某一期開獎。可點上方出現次數格或下方球號。</p>
              </div>

              <div className="picker">
                {Array.from({ length: 49 }, (_, i) => i + 1).map((n) => (
                  <button
                    key={n}
                    type="button"
                    className={`pick ball-${ballColor(n)}${picked.includes(n) ? ' on' : ''}`}
                    onClick={() => setPicked((p) => toggleNumber(p, n))}
                  >
                    {n}
                  </button>
                ))}
              </div>

              <div className="picked-line">
                <span className="muted">你的六個</span>
                <div className="ball-row">
                  {picked.length ? picked.map((n) => <Ball key={n} n={n} />) : <span className="muted">尚未揀號</span>}
                </div>
                <button type="button" className="btn tiny" onClick={() => setPicked([])} disabled={!picked.length}>
                  清除
                </button>
              </div>

              <label className="field">
                <span>對比開獎</span>
                <select value={checkDraw?.id ?? ''} onChange={(e) => setCheckDrawId(e.target.value)}>
                  {draws.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.date} — {d.numbers.join(', ')} + {d.special}
                    </option>
                  ))}
                </select>
              </label>

              {checkDraw && (
                <div className="draw-line">
                  <span className="muted">中獎號碼</span>
                  <div className="ball-row">
                    {checkDraw.numbers.map((n) => (
                      <Ball key={n} n={n} />
                    ))}
                    <Ball n={checkDraw.special} special />
                  </div>
                </div>
              )}

              {prize && (
                <p className={`prize prize-${prize.tier}`}>
                  {prize.label}
                  {prize.specialHit && prize.tier !== 'first' ? '（中特別號碼）' : ''}
                </p>
              )}
            </section>

            <section className="panel" id="odds">
              <div className="section-head">
                <h2>賠率與膽拖</h2>
                <p>每注組合以港幣 $10 計算。</p>
              </div>

              <div className="odds-grid">
                <div className="metric">
                  <span className="metric-label">單式 6/49 組合數</span>
                  <strong>{SINGLE_TICKET_COMBINATIONS.toLocaleString()}</strong>
                </div>
                <div className="metric">
                  <span className="metric-label">頭獎賠率（單式）</span>
                  <strong>1 比 {SINGLE_TICKET_COMBINATIONS.toLocaleString()}</strong>
                </div>
              </div>

              <div className="banker-row">
                <label className="field">
                  <span>膽碼</span>
                  <input
                    type="number"
                    min={0}
                    max={5}
                    value={bankers}
                    onChange={(e) => setBankers(Math.min(5, Math.max(0, Number(e.target.value) || 0)))}
                  />
                </label>
                <label className="field">
                  <span>總選號數</span>
                  <input
                    type="number"
                    min={6}
                    max={49}
                    value={selections}
                    onChange={(e) => setSelections(Math.min(49, Math.max(6, Number(e.target.value) || 6)))}
                  />
                </label>
              </div>

              <div className="metrics">
                <div className="metric">
                  <span className="metric-label">組合數</span>
                  <strong>{comboCount.toLocaleString()}</strong>
                </div>
                <div className="metric">
                  <span className="metric-label">估計費用</span>
                  <strong>HK${betCost.toLocaleString()}</strong>
                </div>
              </div>
            </section>

            <section className="panel" id="import">
              <div className="section-head">
                <h2>開獎紀錄</h2>
                <p>
                  本地檔由 <code>npm run fetch:hkjc</code> 從與{' '}
                  <a href="https://bet.hkjc.com/ch/marksix/results" target="_blank" rel="noreferrer">
                    bet.hkjc.com 六合彩開獎結果
                  </a>{' '}
                  相同的 GraphQL 來源填入。瀏覽器更新可即時拉取約一年；亦可貼上格式{' '}
                  <code>YYYY-MM-DD n1 n2 n3 n4 n5 n6 special</code>。
                </p>
              </div>
              <div className="actions">
                <button type="button" className="btn primary" onClick={() => void loadLive()} disabled={loadingLive}>
                  {loadingLive ? '擷取中…' : '由馬會擷取約一年'}
                </button>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => {
                    if (LOCAL_YEAR.length) {
                      applyDraws(LOCAL_YEAR, 'local')
                      setImportMsg(`已還原本地年度檔（${LOCAL_YEAR.length} 期）。`)
                    } else {
                      applyDraws([], 'empty')
                      setImportMsg('沒有本地年度檔 — 請執行 npm run fetch:hkjc 儲存開獎。')
                    }
                  }}
                >
                  使用本地年度檔
                </button>
              </div>
              <textarea
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                placeholder={'2026-12-15 3 12 19 28 41 47 8\n2026-12-12 5 11 22 33 40 49 16'}
                rows={6}
              />
              <div className="actions">
                <button type="button" className="btn ghost" onClick={handleImport}>
                  匯入貼上的開獎
                </button>
              </div>
              {importMsg && <p className="import-msg">{importMsg}</p>}

              <div className="history">
                {draws.slice(0, 12).map((d) => (
                  <div key={d.id} className="history-row">
                    <span className="history-date">{d.date}</span>
                    <div className="ball-row">
                      {d.numbers.map((n) => (
                        <Ball key={n} n={n} />
                      ))}
                      <Ball n={d.special} special />
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </>
        )}

        {view === 'patterns' && (
          <>
            <section className="panel">
              <div className="section-head">
                <h2>形態與規則挖掘</h2>
                <p>
                  只對歷史正選號碼做描述性挖掘 — 並非預測模型，亦不保證未來開獎。指標：支持度 = 佔期數比例；關聯規則另有置信度
                  ／提升度。
                </p>
              </div>
              <div className="filter-row">
                <span className="muted">視窗</span>
                <div className="chip-toggle">
                  {WINDOW_OPTIONS.map((w) => (
                    <button
                      key={String(w.id)}
                      type="button"
                      className={`chip-btn${patternWindow === w.id ? ' on' : ''}`}
                      onClick={() => setPatternWindow(w.id)}
                    >
                      {w.label}
                    </button>
                  ))}
                </div>
              </div>
              <p className="window-note">
                正在對 {patternDraws.length} 期進行挖掘
                {patternWindow !== 'all' && latestDrawDate ? `（由最近開獎日 ${latestDrawDate} 起計）` : ''}。
              </p>
            </section>

            <section className="panel mine-block">
              <div className="section-head">
                <h2>常見共現</h2>
                <p>常在同一期一齊出現的號碼（對子與三連）。按支持度排序 — 該組合在歷史中出現的比例。</p>
              </div>
              {!patternDraws.length ? (
                <p className="muted">此視窗沒有開獎紀錄。</p>
              ) : (
                <div className="split">
                  <div>
                    <h3>熱門對子</h3>
                    <table className="mine-table">
                      <thead>
                        <tr>
                          <th>號碼</th>
                          <th>次數</th>
                          <th>支持度</th>
                        </tr>
                      </thead>
                      <tbody>
                        {itemsets.pairs.map((row) => (
                          <tr key={row.items.join('-')}>
                            <td>
                              <div className="ball-row compact">
                                {row.items.map((n) => (
                                  <Ball key={n} n={n} />
                                ))}
                              </div>
                            </td>
                            <td>{row.count}</td>
                            <td>{formatPct(row.support)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div>
                    <h3>熱門三連</h3>
                    <table className="mine-table">
                      <thead>
                        <tr>
                          <th>號碼</th>
                          <th>次數</th>
                          <th>支持度</th>
                        </tr>
                      </thead>
                      <tbody>
                        {itemsets.triples.map((row) => (
                          <tr key={row.items.join('-')}>
                            <td>
                              <div className="ball-row compact">
                                {row.items.map((n) => (
                                  <Ball key={n} n={n} />
                                ))}
                              </div>
                            </td>
                            <td>{row.count}</td>
                            <td>{formatPct(row.support)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </section>

            <section className="panel mine-block">
              <div className="section-head">
                <h2>關聯規則</h2>
                <p>
                  由共現得出的簡單「若有這些號碼，則常有該號碼」規則。置信度是前件出現時後件亦出現的比例；提升度 &gt; 1
                  表示高於基線頻率。
                </p>
              </div>
              {!assocRules.length ? (
                <p className="muted">此視窗沒有達到最低支持度／置信度的規則。</p>
              ) : (
                <table className="mine-table">
                  <thead>
                    <tr>
                      <th>規則</th>
                      <th>次數</th>
                      <th>支持度</th>
                      <th>置信度</th>
                      <th>提升度</th>
                    </tr>
                  </thead>
                  <tbody>
                    {assocRules.map((rule) => (
                      <tr key={`${rule.antecedent.join(',')}>${rule.consequent.join(',')}`}>
                        <td>
                          <div className="rule-line">
                            <div className="ball-row compact">
                              {rule.antecedent.map((n) => (
                                <Ball key={n} n={n} />
                              ))}
                            </div>
                            <span className="rule-arrow">→</span>
                            <div className="ball-row compact">
                              {rule.consequent.map((n) => (
                                <Ball key={n} n={n} />
                              ))}
                            </div>
                          </div>
                        </td>
                        <td>{rule.count}</td>
                        <td>{formatPct(rule.support)}</td>
                        <td>{formatPct(rule.confidence)}</td>
                        <td>{rule.lift.toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            <section className="panel mine-block">
              <div className="section-head">
                <h2>結構形態</h2>
                <p>開獎形狀：單雙組合、大小區間、紅藍綠波色、連號對子，以及正選總和區間。</p>
              </div>
              {!patternDraws.length ? (
                <p className="muted">此視窗沒有開獎紀錄。</p>
              ) : (
                <>
                  <div className="split">
                    <div>
                      <h3>單 / 雙組合</h3>
                      <table className="mine-table">
                        <thead>
                          <tr>
                            <th>形態</th>
                            <th>次數</th>
                            <th>佔比</th>
                          </tr>
                        </thead>
                        <tbody>
                          {structural.oddEven.map((row) => (
                            <tr key={row.label}>
                              <td>{row.label}</td>
                              <td>{row.count}</td>
                              <td>{formatPct(row.share)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div>
                      <h3>大小區間</h3>
                      <table className="mine-table">
                        <thead>
                          <tr>
                            <th>形態</th>
                            <th>次數</th>
                            <th>佔比</th>
                          </tr>
                        </thead>
                        <tbody>
                          {structural.zones.map((row) => (
                            <tr key={row.label}>
                              <td>{row.label}</td>
                              <td>{row.count}</td>
                              <td>{formatPct(row.share)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  <div className="split" style={{ marginTop: '1.25rem' }}>
                    <div>
                      <h3>紅藍綠波色</h3>
                      <table className="mine-table">
                        <thead>
                          <tr>
                            <th>組合</th>
                            <th>次數</th>
                            <th>佔比</th>
                          </tr>
                        </thead>
                        <tbody>
                          {structural.colours.map((row) => (
                            <tr key={row.label}>
                              <td>{row.label}</td>
                              <td>{row.count}</td>
                              <td>{formatPct(row.share)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div>
                      <h3>總和區間</h3>
                      <table className="mine-table">
                        <thead>
                          <tr>
                            <th>區間</th>
                            <th>次數</th>
                            <th>佔比</th>
                          </tr>
                        </thead>
                        <tbody>
                          {structural.sumBands.map((row) => (
                            <tr key={row.label}>
                              <td>{row.label}</td>
                              <td>{row.count}</td>
                              <td>{formatPct(row.share)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  <div style={{ marginTop: '1.25rem' }}>
                    <h3>連號對子</h3>
                    <p className="window-note">如同 12–13 在同一期出現的對子。</p>
                    <div className="pill-row">
                      {structural.consecutive.length ? (
                        structural.consecutive.map((c) => (
                          <span key={`${c.a}-${c.b}`} className="stat-chip">
                            <Ball n={c.a} />
                            <Ball n={c.b} /> ×{c.count} ({formatPct(c.support)})
                          </span>
                        ))
                      ) : (
                        <span className="muted">此視窗沒有</span>
                      )}
                    </div>
                  </div>
                </>
              )}
            </section>

            <section className="panel mine-block">
              <div className="section-head">
                <h2>滯後／再現</h2>
                <p>
                  某號碼出現後，在之後 {lagPatterns.lag} 期內再次出現的頻率（按時間順序）。僅供描述 — 不會改變頭獎賠率。
                </p>
              </div>
              {!lagPatterns.patterns.length ? (
                <p className="muted">此視窗開獎不足。</p>
              ) : (
                <table className="mine-table">
                  <thead>
                    <tr>
                      <th>號碼</th>
                      <th>出現次數</th>
                      <th>再現 ≤{lagPatterns.lag}</th>
                      <th>比率</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lagPatterns.patterns.map((row) => (
                      <tr key={row.number}>
                        <td>
                          <Ball n={row.number} />
                        </td>
                        <td>{row.appearances}</td>
                        <td>{row.reappearances}</td>
                        <td>{formatPct(row.rate)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          </>
        )}

        {view === 'strategies' && (
          <>
            <section className="panel">
              <div className="section-head">
                <h2>揀號策略對比頭獎</h2>
                <p>
                  單注六合彩頭獎賠率固定為{' '}
                  <strong>1 比 {SINGLE_TICKET_COMBINATIONS.toLocaleString()}</strong>
                  （約 1,398 萬）。任何歷史形態、熱號表或「最高」演算法，都無法系統性提高未來頭獎機會。
                </p>
              </div>
              <div className="disclaimer">
                <p>
                  <strong>誠實結論：</strong>
                  以下形態挖掘與揀號策略僅供探索與教育。它們
                  <em>不會</em>
                  比純隨機六個號碼提高頭獎賠率。一年回測預期頭獎約 0 次 — 這正是重點。
                </p>
              </div>
            </section>

            <section className="panel mine-block">
              <div className="section-head">
                <h2>建議六個</h2>
                <p>選一種策略填入核對彩票。同樣聲明：不會比純隨機提高頭獎賠率。</p>
              </div>
              <label className="field">
                <span>策略</span>
                <select
                  value={suggestStrategy}
                  onChange={(e) => setSuggestStrategy(e.target.value as StrategyId)}
                >
                  {STRATEGIES.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </label>
              <p className="window-note">{STRATEGIES.find((s) => s.id === suggestStrategy)?.blurb}</p>
              <div className="actions">
                <button type="button" className="btn primary" onClick={suggestWithStrategy} disabled={!draws.length}>
                  用策略建議六個
                </button>
                <button type="button" className="btn ghost" onClick={() => setPicked(randomPick())}>
                  改用純隨機
                </button>
              </div>
              <div className="picked-line">
                <span className="muted">建議號碼</span>
                <div className="ball-row">
                  {picked.length === 6 ? (
                    picked.map((n) => <Ball key={n} n={n} />)
                  ) : (
                    <span className="muted">按建議以填入六個號碼</span>
                  )}
                </div>
              </div>
            </section>

            <section className="panel mine-block">
              <div className="section-head">
                <h2>無前瞻回測</h2>
                <p>
                  對每一期歷史開獎（先暖機 20 期），只用<em>之前的開獎</em>組成注碼，再對該期計分。頭獎 = 中齊 6
                  個正選。較低獎級按一般六合彩對獎規則（含特別號碼）。
                </p>
              </div>
              {!backtests.length || !backtests[0]?.trials ? (
                <p className="muted">需要超過 20 期才能回測。</p>
              ) : (
                <>
                  <p className="window-note">
                    {backtests[0].trials} 次試驗 · 已載入 {draws.length} 期 · 頭獎欄是教育重點。
                  </p>
                  <div className="table-scroll">
                    <table className="mine-table backtest-table">
                      <thead>
                        <tr>
                          <th>策略</th>
                          <th>試驗次數</th>
                          <th>頭獎</th>
                          <th>任一獎</th>
                          <th>平均正選命中</th>
                          <th>中 3+ 佔比</th>
                        </tr>
                      </thead>
                      <tbody>
                        {backtests.map((row) => {
                          const threePlus =
                            row.tierCounts.first +
                            row.tierCounts.second +
                            row.tierCounts.third +
                            row.tierCounts.fourth +
                            row.tierCounts.fifth +
                            row.tierCounts.sixth +
                            row.tierCounts.seventh
                          return (
                            <tr key={row.strategy}>
                              <td>{row.label}</td>
                              <td>{row.trials}</td>
                              <td className={row.firstPrize === 0 ? 'cell-zero' : ''}>{row.firstPrize}</td>
                              <td>
                                {row.anyPrize}{' '}
                                <span className="muted">({formatPct(row.trials ? row.anyPrize / row.trials : 0)})</span>
                              </td>
                              <td>{row.avgMainMatches.toFixed(2)}</td>
                              <td>{formatPct(row.trials ? threePlus / row.trials : 0)}</td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                  <p className="window-note">
                    若每種策略頭獎都是 <strong>0</strong>，符合預期：約 100–200 次試驗無法對抗 1 比 1,400
                    萬的賠率。低獎級差異只是噪音／描述，並非頭獎優勢。
                  </p>
                </>
              )}
            </section>

            <section className="panel mine-block">
              <div className="section-head">
                <h2>各揀號方式說明</h2>
                <p>簡短說明 — 全部用歷史塑形，沒有一種會改變真正的頭獎機率。</p>
              </div>
              <ul className="strategy-list">
                {STRATEGIES.map((s) => (
                  <li key={s.id}>
                    <strong>{s.label}</strong>
                    <span>{s.blurb}</span>
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}
      </main>

      <footer className="footer">
        <p>
          Mark Six Analysor · 結果經馬會公開 GraphQL · 生肖按馬年（2026）· 僅供分析，與馬會無關 ·
          形態挖掘不會比隨機提高頭獎賠率。
        </p>
      </footer>
    </div>
  )
}
