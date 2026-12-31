import {Camera, ChevronLeft, ChevronRight, Code, Layers as LayersIcon, LoaderCircle, Maximize, PanelRight, RotateCw, TrendingUp, TriangleAlert} from 'lucide-react';
import {lazy, type ReactNode, Suspense, useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {toast} from 'sonner';
import {useLocation, useParams, useSearchParams} from 'wouter';
import {EquityReport} from '@/chart/EquityChart';
import {PriceChart} from '@/chart/PriceChart';
import type {ChartView, Shown} from '@/chart/view';
import {type Result, runOn} from '@/engine/rules.js';
import {Nothing, useCode} from '@/lib/code';
import {Frames, loadStock, type Stock, stockOf} from '@/lib/data';
import {useFresh} from '@/lib/fresh';
import {useLineAlerts} from '@/lib/lines';
import {useIndicators} from '@/lib/indicators';
import {type Live, useLive} from '@/lib/live';
import {useFeed, useQuote} from '@/lib/quotes';
import {clock, dateOf, dayName, f1, pct, plural, price, tone} from '@/lib/format';
import {showPf, showWin, statsOf} from '@/lib/stats';
import {choose, costKind, filtersOn, type Layer, Layers, set, settingsOf, toggleWatch, useCost, useFilters, useSettings, useShownId, useShownName, useStore} from '@/lib/store';
import {baseOf, type ShownId, Strategies, StrategyIds, usesBreaks} from '@/lib/strategies';
import {AlertBox, AlertButton} from '@/parts/Alerts';
import {DrawRail} from '@/parts/DrawTools';
import {PaperStrip} from '@/parts/Paper';
import {IndicatorBoxes, IndicatorButton} from '@/parts/Indicators';
import {LiveDot, PriceTag, tradedAt} from '@/parts/LivePrice';
import {Resizer} from '@/parts/Resizer';
import {openSearch} from '@/parts/Search';
import {StrategyPanel} from '@/parts/StrategyPanel';
import {Stats, TradeList} from '@/parts/Trades';
import {Watchlist} from '@/parts/Watchlist';
import {Badge, Button, Choice, cn, Popover, Star, Switch, Tip} from '@/ui';

// The editor is only loaded once it is opened
const CodePanel = lazy(() => import('@/parts/Code').then(m => ({default: m.CodePanel})));

export function ChartPage() {
  const symbol = decodeURIComponent(useParams<{symbol: string}>().symbol ?? ''), info = stockOf(symbol), [stock, setStock] = useState<Stock | null>(null), [slow, setSlow] = useState(false), [failed, setFailed] = useState(false), [tries, setTries] = useState(0);
  useEffect(() => {
    if (!info) return;
    let live = true;
    setFailed(false);
    const timer = setTimeout(() => setSlow(true), 200);
    loadStock(info).then(s => { if (live) { setStock(s); set(x => ({last: s.symbol, recent: [s.symbol, ...x.recent.filter(y => y !== s.symbol)].slice(0, 6)})); } }, e => { console.error(e); if (live) setFailed(true); })
      .finally(() => { clearTimeout(timer); if (live) setSlow(false); });
    document.title = `${symbol}, GenOne Charts`;
    return () => { live = false; clearTimeout(timer); setSlow(false); };
  }, [info, tries]);
  if (!info) return <Message title={`There is no stock with the code ${symbol}`}><Button kind="main" onClick={() => openSearch()}>Search stocks</Button></Message>;
  if (failed) return <Message title={`${info.name} could not be opened`}><p className="text-dim">Check that the website is still running, then try again.</p><Button kind="main" onClick={() => setTries(n => n + 1)}>Try again</Button></Message>;
  if (!stock) return <Message title={slow ? `Opening ${info.name}…` : ''} />;
  return <Desk stock={stock} opening={slow ? info.name : ''} />;
}
/** What is known about the newest candles, beside the buttons under the chart */
function LiveNote({live: {state, chart, why, retry}, onShow}: {live: Live; onShow: () => void}) {
  const [slow, setSlow] = useState(false), end = chart.bars[chart.bars.length - 1][0], fresh = dateOf(end) > chart.info.to, status = useFeed(f => f.status), quote = useQuote(chart.symbol);
  useEffect(() => { setSlow(false); if (state === 'loading') { const t = setTimeout(() => setSlow(true), 4000); return () => clearTimeout(t); } }, [state]);
  const pill = 'flex h-10 shrink-0 items-center gap-2 rounded-full bg-raise px-3.5 text-[13px]';
  if (state === 'ready' && quote && status !== 'closed') return <Tip text={quote.stale ? 'New prices are not arriving. It keeps trying' : 'Go to the newest candles'}><button type="button" onClick={onShow} className={cn(pill, 'tabular-nums transition-colors hover:bg-hover')}><LiveDot on={!quote.stale} />{quote.stale ? `Not updating since ${tradedAt(quote)}` : `Live, ${tradedAt(quote)}`}</button></Tip>;
  if (state === 'ready') return <Tip text={fresh ? 'Go to the newest candles' : 'The market data server has nothing newer'}><button type="button" onClick={onShow} className={cn(pill, 'transition-colors hover:bg-hover')}><span className={cn('size-2 rounded-full', fresh ? 'bg-up' : 'bg-dim')} />{fresh ? `Up to ${dayName(end)}, ${clock(end)}` : `Nothing newer than ${dayName(end)}`}</button></Tip>;
  if (state === 'off') return <p role="status" className={cn(pill, 'text-dim')}>Live prices are not set up</p>;
  if (state === 'failed') return <p role="alert" className={cn(pill, 'max-w-full pr-1.5')}><TriangleAlert size={15} className="shrink-0 text-signal" /><span className="truncate" title={why}>{why}</span><Button kind="quiet" className="h-7 bg-hover px-2.5 text-[13px]" onClick={retry}><RotateCw size={14} />Try again</Button></p>;
  return <p role="status" className={cn(pill, 'text-dim')}><LoaderCircle size={15} className="animate-spin" />{slow ? 'Waking the market data server, up to a minute' : 'Getting the newest candles'}</p>;
}
const Message = ({title, children}: {title: string; children?: ReactNode}) => <div className="grid h-full place-content-center justify-items-center gap-4 p-6 text-center" role="status"><h1 className="display text-[22px]">{title}</h1>{children}</div>;

function Desk({stock, opening}: {stock: Stock; opening: string}) {
  const {strategy: chosenOne, python, frame, show, panel, tab, report, code} = useStore(), strategy = useShownId(), settings = useSettings(chosenOne), filters = useFilters(), cost = useCost(), [query] = useSearchParams(), day = query.get('day'), wanted = Number(query.get('trade'));
  const view = useRef<ChartView>(null), page = useRef<HTMLDivElement>(null), [selected, setSelected] = useState(-1);
  const ran = useCode(stock), result = useMemo(() => (python ? ran?.result ?? Nothing : runOn(stock, chosenOne, settings, filters)), [stock, chosenOne, settings, filters, python, ran]), waiting = !!python && !ran;
  const live = useLive(stock, () => view.current?.touch()), chart = live.chart, indicators = useIndicators(s => s.list);
  useLineAlerts(chart, useFresh(stock.info).close);
  const shown = useMemo<Shown>(() => ({stock: chart, frame, result, strategy, cost, filters, show, indicators}), [chart, frame, result, strategy, cost, filters, show, indicators]);
  const {trades} = result, last = useRef<{stock?: Stock; strategy?: ShownId; python?: typeof python; frame?: number; result?: Result; day?: string | null; wanted?: number; waiting?: boolean}>({});

  const pick = useCallback((i: number) => { if (trades.length) { const n = (i + trades.length) % trades.length; setSelected(n); view.current?.pick(n); } }, [trades]);
  // A new stock opens at its newest candle, or at the day in the address. A new strategy shows its latest trade. Changed settings keep the chosen trade if it still exists.
  useEffect(() => {
    const old = last.current, chosen = old.result?.trades[selected];
    if (waiting && old.stock === stock) return;               // Python is still working on its first result here
    last.current = {stock, strategy, python, frame, result, day, wanted, waiting};
    const asked = () => { const n = wanted ? trades.findIndex(t => t.entry_time === wanted) : -1; return n < 0 ? trades.findIndex(t => t.date === day) : n; };
    if (old.stock !== stock || old.strategy !== strategy || old.day !== day || old.wanted !== wanted) {
      const n = old.stock !== stock || old.day !== day || old.wanted !== wanted ? asked() : -1;
      if (n >= 0) pick(n); else if (day && old.stock !== stock) { setSelected(-1); view.current?.mark(-1); view.current?.goTo(day); }
      else if (old.stock === stock && trades.length) pick(trades.length - 1);
      else { setSelected(-1); view.current?.mark(-1); view.current?.goLatest(); }
    } else if (old.frame !== frame) { if (chosen) pick(selected); else view.current?.goLatest(); }
    else if (old.result !== result) { if (old.waiting && day && asked() >= 0) { pick(asked()); return; } const n = chosen ? trades.findIndex(t => t.entry_time === chosen.entry_time) : -1; if (n < 0 && python !== old.python && trades.length) { pick(trades.length - 1); return; } setSelected(n); view.current?.mark(n); }
  }, [stock, strategy, frame, result, day, wanted, waiting]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || document.querySelector('[role=dialog],[role=listbox]') || (e.target as HTMLElement).closest('input,select,textarea,[role=combobox],[role=radio],[role=tab],[role=separator],[contenteditable]')) return;
      if (e.key === 'ArrowRight') { e.preventDefault(); pick(selected + 1); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); pick(selected < 0 ? -1 : selected - 1); }
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [pick, selected]);
  const goDay = (want: string) => { const d = chart.days.find(x => x.date >= want) ?? chart.days[chart.days.length - 1]; if (want < '2000') return; setSelected(-1); view.current?.mark(-1); view.current?.goTo(d.date); };
  const save = () => { view.current?.picture().toBlob(b => { if (!b) return; const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `${stock.symbol}-${frame}m.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); toast('Picture of the chart saved'); }); };

  return <div ref={page} className="flex h-full flex-col gap-2 py-2 pr-2 max-lg:h-auto max-lg:min-h-full max-md:px-2">
    <div className="card flex h-14 shrink-0 items-center gap-1 overflow-x-auto rounded-[16px] px-2" role="toolbar" aria-label="Chart">
      <Head stock={chart} /><Bar />
      <Choice small label="Timeframe" value={frame} onChange={v => set({frame: v})} options={Frames} />
      <IndicatorButton />
      <Tip text="Write your own strategy in Python"><Button kind="quiet" on={code} onClick={() => set({code: !code, report: false})}><Code size={16} />Code</Button></Tip>
      <Popover className="w-72 px-4 py-3" trigger={<Button kind="quiet"><LayersIcon size={16} />Show</Button>}>
        {(Object.keys(Layers) as Layer[]).map(k => <Switch key={k} on={show[k]} onChange={v => set({show: {...show, [k]: v}})}>{Layers[k]}</Switch>)}
        {(frame !== 5 || !usesBreaks(strategy)) && <p className="mt-2 border-t pt-2 text-[12.5px] text-dim">Breakouts are marked on the 5m chart, for the strategies that use them.</p>}
      </Popover><Bar />
      <Button kind="quiet" onClick={() => pick(selected < 0 ? -1 : selected - 1)} disabled={!trades.length} title="Left arrow key"><ChevronLeft size={16} />Previous trade</Button>
      <Button kind="quiet" onClick={() => pick(selected + 1)} disabled={!trades.length} title="Right arrow key">Next trade<ChevronRight size={16} /></Button>
      <span className="flex-1" />
      <AlertButton info={stock.info} />
      <Tip text="Save a picture of the chart"><Button kind="quiet" className="w-8 px-0" aria-label="Save a picture of the chart" onClick={save}><Camera size={17} /></Button></Tip>
      <Tip text="Full screen"><Button kind="quiet" className="w-8 px-0" aria-label="Full screen" onClick={() => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen())}><Maximize size={16} /></Button></Tip>
      <Tip text={panel ? 'Hide the side panel' : 'Show the side panel'}><Button kind="quiet" on={panel} className="w-8 px-0" aria-label="Side panel" onClick={() => set({panel: !panel})}><PanelRight size={17} /></Button></Tip>
      <Button kind="main" on={report} className="ml-1 h-9 px-4 aria-pressed:bg-hover aria-pressed:text-text" onClick={() => set({report: !report, code: false})}><TrendingUp size={16} />Report</Button>
    </div>
    <AlertBox stock={chart} /><IndicatorBoxes frame={frame} /><PaperStrip symbol={stock.symbol} />
    <div className="flex min-h-0 flex-1 gap-2 max-lg:flex-col">
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="card lit-soft flex min-h-40 flex-1 flex-col overflow-hidden max-lg:h-[62vh] max-lg:flex-none">
          <div className="flex min-h-0 flex-1 max-lg:flex-col-reverse"><DrawRail symbol={stock.symbol} /><div className="relative min-h-0 min-w-0 flex-1"><PriceChart shown={shown} ref={view} />{opening && <p role="status" className="absolute inset-0 z-20 grid place-items-center bg-card/75 text-[16px]">Opening {opening}…</p>}</div></div>
          <div className="mb-2.5 flex shrink-0 flex-wrap items-center justify-center gap-2 px-2.5"><LiveNote live={live} onShow={() => { setSelected(-1); view.current?.mark(-1); view.current?.goLatest(); }} />
          <div className="flex h-10 max-w-full shrink-0 items-center gap-0.5 overflow-x-auto rounded-full bg-raise px-1.5">
            {Ranges.filter(([n]) => frame !== 375 || n > 5).map(([n, name]) => <Button key={n} kind="quiet" className="h-7 px-2.5 text-[13px]" onClick={() => view.current?.lastDays(n)}>{name}</Button>)}
            <Button kind="quiet" className="h-7 px-2.5 text-[13px]" onClick={() => view.current?.fit()}>All data</Button><Bar />
            <label className="flex shrink-0 items-center gap-2 px-1 text-[13px] text-dim">Go to<input key={stock.symbol} type="date" min={stock.info.from} max={chart.days[chart.days.length - 1].date} onChange={e => e.target.value && goDay(e.target.value)} className="h-7 rounded-full bg-hover px-3 text-text outline-none focus:border-accent" /></label>
          </div></div>
        </div>
        {code ? <Suspense fallback={<section className="card grid shrink-0 place-items-center text-dim" style={{height: useStore.getState().codeHeight}}>Opening the editor…</section>}><CodePanel /></Suspense> : report && <Report stock={stock} result={result} cost={cost} />}
      </div>
      {panel && <aside aria-label="Strategy, trades and watchlist" className="card flex w-[348px] shrink-0 flex-col overflow-hidden max-lg:w-full">
        <div className="p-3"><Choice small label="Side panel" className="w-full [&>*]:flex-1 [&>*]:px-1" value={tab} onChange={v => set({tab: v})} options={[['strategy', 'Strategy'], ['trades', `Trades (${trades.length})`], ['watch', 'Watchlist']]} /></div>
        {tab === 'watch' ? <Watchlist current={stock.symbol} /> : <>
          <Stats trades={trades} cost={cost} />
          {tab === 'trades' ? <TradeList trades={trades} cost={cost} selected={selected} onPick={pick} empty={waiting ? 'Python is working on it…' : ran?.problem ? 'The code has a mistake, so there are no trades. See Code.' : 'No trades with these settings.'} />
            : <div className="min-h-0 flex-1 overflow-y-auto"><StrategyPanel note={<Before stock={stock} cost={cost} />} /></div>}
        </>}
      </aside>}
    </div>
  </div>;
}
/** Trading days in each button under the chart */
const Ranges = [[1, '1D'], [5, '5D'], [21, '1M'], [63, '3M'], [125, '6M'], [250, '1Y'], [1250, '5Y']] as const;
const Bar = () => <span aria-hidden className="mx-1.5 h-5 w-px shrink-0 bg-line" />;

function Head({stock}: {stock: Stock}) {
  const {info, jumps} = stock, now = useFresh(info);
  const on = useStore(s => s.watch.includes(info.symbol));
  return <>
    <button type="button" onClick={() => openSearch()} title={`${info.name}. Click to change the stock`} className="flex h-10 shrink-0 items-center gap-2.5 rounded-full bg-raise pr-4 pl-1.5 text-left transition-colors hover:bg-hover"><Badge symbol={info.symbol} size={30} /><span><h1 className="text-[15px] leading-tight font-semibold">{info.symbol}</h1>{info.name !== info.symbol && <span className="block max-w-40 truncate text-[12px] leading-tight text-dim">{info.name}</span>}</span></button>
    <Tip text={on ? 'Remove from the watchlist' : 'Add to the watchlist'}><button type="button" aria-pressed={on} aria-label="In the watchlist" onClick={() => toggleWatch(info.symbol)} className="grid size-8 shrink-0 place-items-center rounded-full hover:bg-hover"><Star on={on} /></button></Tip>
    <PriceTag className="shrink-0" of={now} />
    {jumps.length > 0 && <Popover align="start" className="w-80 p-4 leading-relaxed" trigger={<Button kind="quiet" className="text-signal"><TriangleAlert size={15} />Price jump</Button>}>
      The price jumped over 20% overnight on {jumps.map(([d, g]) => `${dayName(d)} (${g > 0 ? '+' : ''}${g}%)`).join(', ')}. This can be a split or bonus the data was not adjusted for, or bad data, so {jumps.length > 1 ? 'those days are' : 'that day is'} not traded. “Bought and held” in the report is wrong if so.</Popover>}
  </>;
}

/** What the starting settings would have given, once something was changed */
function Before({stock, cost}: {stock: Stock; cost: number}) {
  const id = useStore(s => s.strategy), changed = useStore(s => Object.keys(s.changes[id] ?? {}).length > 0), filters = useFilters();
  const s = useMemo(() => (changed ? statsOf(runOn(stock, id, baseOf(id), filters).trades, cost) : null), [stock, id, changed, filters, cost]);
  return s && <p className="text-[12.5px] text-dim" role="status">Starting settings gave {plural(s.trades, 'trade')}, {showWin(s)} wins, PF {showPf(s)}, {pct(s.avg)} a trade.</p>;
}

function Report({stock, result: {trades}, cost}: {stock: Stock; result: Result; cost: number}) {
  const tab = useStore(s => s.reportTab), height = useStore(s => s.reportHeight), id = useShownId(), name = useShownName(), filters = useFilters();
  return <section aria-label="Report" className="card relative flex shrink-0 flex-col max-lg:h-auto!" style={{height}}>
    <Resizer label="Report height" height={height} onChange={h => set({reportHeight: h})} />
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2.5"><Choice small label="Report" value={tab} onChange={v => set({reportTab: v})} options={[['equity', 'Equity'], ['years', 'By year'], ['compare', 'Compare strategies']]} /><span className="text-dim">{name} on {stock.symbol}{id !== 'code' && `. Filters: ${filtersOn(filters)}`}</span></div>
    <div className="min-h-0 flex-1 overflow-y-auto max-lg:min-h-80">{tab === 'equity' ? <div className="h-full min-h-72"><EquityReport stock={stock} trades={trades} /></div> : tab === 'years' ? <Years trades={trades} cost={cost} /> : <Compare stock={stock} />}</div>
  </section>;
}
const table = 'w-full max-w-3xl text-right [&_td]:border-b [&_td]:py-2 [&_td]:pl-4 [&_td:first-child]:pl-5 [&_td:first-child]:text-left [&_th]:py-1 [&_th]:pl-4 [&_th]:font-normal [&_th]:text-dim [&_th:first-child]:pl-5 [&_th:first-child]:text-left';
function Years({trades, cost}: {trades: Result['trades']; cost: number}) {
  const years = Map.groupBy(trades, t => t.date.slice(0, 4));
  return <table className={table}><thead><tr><th>Year</th><th>Trades</th><th>Win rate</th><th>Profit factor</th><th>Average trade</th></tr></thead><tbody>
    {[...years].map(([y, T]) => { const s = statsOf(T, cost); return <tr key={y}><td>{y}</td><td>{s.trades}</td><td>{showWin(s)}</td><td>{showPf(s)}</td><td className={tone(s.avg)}>{pct(s.avg)}</td></tr>; })}</tbody></table>;
}
function Compare({stock}: {stock: Stock}) {
  const state = useStore(), filters = useFilters(), rows = useMemo(() => StrategyIds.map(id => { const T = runOn(stock, id, settingsOf(state, id), filters).trades, c = state.costs[costKind(id)].pct; return {id, c, before: statsOf(T), after: statsOf(T, c)}; }), [stock, filters, state.changes, state.costs]);
  return <table className={table}><thead><tr><th>Strategy, with its current settings</th><th>Trades</th><th>Win rate</th><th>PF before costs</th><th>PF after costs</th><th>Costs</th></tr></thead><tbody>
    {rows.map(r => <tr key={r.id} className={cn(!state.python && r.id === state.strategy && 'bg-raise')}><td><button type="button" className="font-medium hover:underline" onClick={() => choose(r.id)}>{Strategies[r.id].name}</button></td><td>{r.before.trades}</td><td>{showWin(r.before)}</td><td>{showPf(r.before)}</td><td className={tone(r.after.avg)}>{showPf(r.after)}</td><td>{f1(r.c * 100) === '0.0' ? '0' : r.c}%</td></tr>)}</tbody></table>;
}
