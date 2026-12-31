import {useVirtualizer} from '@tanstack/react-virtual';
import {ArrowDown, ArrowUp, Download, LoaderCircle, Play, Search, Square, X} from 'lucide-react';
import {Popover as P} from 'radix-ui';
import {type ReactNode, useDeferredValue, useEffect, useMemo, useRef, useState} from 'react';
import {toast} from 'sonner';
import {Link} from 'wouter';
import {findStocks, type StockInfo, theList} from '@/lib/data';
import {clock, count, dateOf, dayName, f1, pct, plural, price, tone} from '@/lib/format';
import {codeKey, loadFullRuns, type OneStock, type Run, runKey, startCode, startRun, stopRun, useRuns, withTrades} from '@/lib/runs';
import {showPf, showWin, type Tally, tally} from '@/lib/stats';
import {type By, clicked, sorted as inOrder} from '@/lib/sort';
import {costKind, set, useFilters, useSettings, useShownId, useShownName, useStore} from '@/lib/store';
import {chartPath} from '@/parts/Search';
import {SortBar, type Sorting} from '@/parts/SortBar';
import {StrategyPanel} from '@/parts/StrategyPanel';
import {type Details, exitWords} from '@/lib/details';
import {download} from '@/lib/export';
import {Badge, Button, Choice, cn, NumberField, Popover, Select} from '@/ui';

interface Measured { all: Tally; before: Tally; after: Tally; long: Tally; short: Tally }
// "all", "long" and "short" follow the costs switch. Profit factor is always shown both ways.
function measure({pct, long}: OneStock, cost: number, on: boolean): Measured {
  const c = on ? cost : 0, before = tally(pct), after = tally(pct, cost);
  return {all: on ? after : before, before, after, long: tally(pct.filter((_, i) => long[i]), c), short: tally(pct.filter((_, i) => !long[i]), c)};
}
const join = (list: OneStock[]): OneStock => {
  const n = list.reduce((a, r) => a + r.pct.length, 0), out = {pct: new Float32Array(n), long: new Uint8Array(n)};
  let p = 0;
  for (const r of list) { out.pct.set(r.pct, p); out.long.set(r.long, p); p += r.pct.length; }
  return out;
};
const good = (s: Tally) => (s.trades ? tone(s.pf - 1) : 'text-dim');

export function Backtest() {
  const id = useShownId(), name = useShownName(), python = useStore(s => s.python), strategy = useStore(s => s.strategy), settings = useSettings(strategy), filters = useFilters(), {runs, job, problem} = useRuns(), [failed, setFailed] = useState(false), key = python ? codeKey(python.source) : runKey(strategy, settings, filters);
  const load = () => { setFailed(false); loadFullRuns().catch(e => { console.error(e); setFailed(true); }); };
  useEffect(() => { document.title = 'Backtest, GenOne Charts'; load(); }, []);
  const ready = runs.find(r => r.key === key), run = ready ?? runs.findLast(r => r.id === id), stocks = theList().stocks;
  return <div className="flex h-full gap-2 py-2 pr-2 max-lg:h-auto max-lg:flex-col max-md:px-2">
    <div className="flex min-w-0 flex-1 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 px-3 pt-4 pb-3">
        <div className="min-w-60 flex-1"><h1 className="display text-[28px]">{name} <span className="text-dim">on {stocks.length} stocks</span></h1>
          <p className="mt-1.5 text-dim">{job ? `Running ${job.about}` : run ? run.about : python ? 'This code has not been run on all stocks yet.' : 'Not run yet with these settings.'}{run?.failed.length && !job ? `. Could not be read: ${run.failed.join(', ')}` : ''}</p>
          {!ready && run && !job && <p className="mt-1 text-signal">{python ? 'These results are from other code than the one on the chart.' : run.key === runKey(strategy, settings, filters, '') ? 'Newer days have been added since these results. Run it again to include them.' : 'Your settings have changed since these results.'}</p>}</div>
        {run && <Export run={run} hidden={!!job} />}
        {job ? <Button kind="soft" className="h-10 px-5" onClick={stopRun}><Square size={14} />Stop at {job.done} of {stocks.length}</Button>
          : !ready && <Button kind="main" className="h-10 px-5" onClick={() => (python ? startCode(python) : void startRun(strategy, settings, filters))}><Play size={15} />{python ? 'Run this code' : 'Run these settings'} on all stocks</Button>}
        <div role="progressbar" aria-label="Stocks done" aria-valuemin={0} aria-valuemax={stocks.length} aria-valuenow={job?.done ?? 0} className={cn('h-1 w-full overflow-hidden rounded-full bg-raise', !job && 'hidden')}><div className="h-full rounded-full bg-accent transition-[width]" style={{width: `${(job?.done ?? 0) / stocks.length * 100}%`}} /></div>
      </div>
      {problem && <p role="alert" className="rounded-2xl bg-down/15 px-4 py-3">{problem}</p>}
      {run ? <Results key={run.key} run={run} /> : <p className="card p-5 text-dim">{failed ? <>The finished runs could not be loaded. <Button kind="soft" className="ml-2 text-text" onClick={load}>Try again</Button></> : job ? 'Results appear when every stock is done.' : runs.length ? 'Run it to see every stock’s result.' : 'Loading the finished runs…'}</p>}
    </div>
    <aside aria-label="Strategy settings" className="card w-[348px] shrink-0 overflow-y-auto max-lg:w-full"><StrategyPanel /></aside>
  </div>;
}

function Export({run, hidden}: {run: Run; hidden: boolean}) {
  const cost = useStore(s => s.costs[costKind(run.id)].pct), gone = useStore(s => s.removed[run.id]), [busy, setBusy] = useState(false);
  const go = async (kind: 'xlsx' | 'csv') => {
    setBusy(true);
    try { const full = await withTrades(run); if (full) await download(full, cost, new Set(gone), kind); else if (!useRuns.getState().problem) toast('Nothing was exported, because the run was stopped'); }
    catch (e) { console.error(e); toast.error('The file could not be made', {description: String((e as Error)?.message ?? e)}); } finally { setBusy(false); }
  };
  const row = (kind: 'xlsx' | 'csv', name: string, what: string) => <P.Close asChild><button type="button" onClick={() => void go(kind)} className="block w-full rounded-xl px-3 py-2 text-left outline-none hover:bg-hover focus-visible:bg-hover"><span className="block font-medium">{name}</span><span className="text-[12.5px] text-dim">{what}</span></button></P.Close>;
  return hidden ? null : busy ? <Button kind="soft" className="h-10 px-5" disabled><LoaderCircle size={15} className="animate-spin" />Making the file</Button>
    : <Popover align="end" className="w-80" trigger={<Button kind="soft" className="h-10 px-5"><Download size={15} />Export</Button>}>{row('xlsx', 'Excel, everything', 'Summary by year and exit, every stock, every trade, and the rules or your code')}{row('csv', 'CSV, every trade', 'One line for each trade, for any other program')}
      <p className="px-3 pt-1 pb-2 text-[12.5px] text-dim">Both include all trades, whatever you filtered. After costs means {cost}% per trade.</p></Popover>;
}
/** The filters above every single trade */
interface Only { side: 'all' | 'long' | 'short'; won: 'all' | 'won' | 'lost'; why: string; year: string }
const NoOnly: Only = {side: 'all', won: 'all', why: 'all', year: 'all'};
function Results({run}: {run: Run}) {
  const [only, setOnly] = useState(NoOnly);
  const stocks = theList().stocks, {pct: cost, on} = useStore(s => s.costs[costKind(run.id)]), [text, setText] = useState(''), wanted = useDeferredValue(text), single = run.list.some(r => r.details), [asking, setAsking] = useState(false), [chosen, setTab] = useState<'trades' | 'stocks'>('stocks'), tab = single ? chosen : 'stocks';
  const gone = useStore(s => s.removed[run.id]), out = useMemo(() => new Set(gone), [gone]), remove = (next: Iterable<string>) => set(s => ({removed: {...s.removed, [run.id]: [...next]}}));
  const rows = useMemo(() => run.list.map(r => measure(r, cost, on)), [run, cost, on]);
  const keep = useMemo(() => { const f = new Set(findStocks(wanted)); return stocks.flatMap((s, i) => (f.has(s) ? [i] : [])); }, [stocks, wanted]);
  const usual = useMemo(() => usualLeast(run), [run]), least = useStore(s => s.least[run.id]) ?? usual, enough = useMemo(() => (wanted.trim() ? keep : keep.filter(i => run.list[i].pct.length >= least)), [keep, wanted, least, run]);
  const sorting = useStore(s => s.sorts[tab === 'stocks' ? 'stocks' : 'own'].by.length > 0);
  // Removed stocks stay removed: "Put all back" is for those
  const filtered = !!text || Object.values(only).some(v => v !== 'all') || (tab === 'stocks' && least > 0), clear = () => { setText(''); setOnly(NoOnly); set(s => ({least: {...s.least, [run.id]: 0}})); };
  const there = useMemo(() => keep.filter(i => !out.has(stocks[i].symbol)), [keep, out]);
  const total = useMemo(() => measure(join(run.list), cost, on), [run, cost, on]), left = useMemo(() => (out.size ? measure(join(run.list.filter((_, i) => !out.has(stocks[i].symbol))), cost, on) : null), [run, out, cost, on]);
  const zero = useMemo(() => stocks.filter((s, i) => run.list[i].pct.length && !run.list[i].pct.some(x => x > 0) && !out.has(s.symbol)), [run, out]), few = zero.filter(s => run.list[stocks.indexOf(s)].pct.length < 5).length;
  return <>
    <div className="grid shrink-0 grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] gap-2 max-xl:grid-cols-1">
      <section aria-label="Totals" className="card lit p-5"><h2 className="text-dim">{left ? `Without ${plural(out.size, 'removed stock')}` : 'Every stock'}{on ? `, after ${cost}% costs per trade` : ', before costs'}</h2>
        <dl className="mt-3 grid grid-cols-4 gap-x-4 gap-y-4 max-sm:grid-cols-2">{Totals(rows.filter((r, i) => r.all.trades && !out.has(stocks[i].symbol)).length, rows.filter(r => r.all.trades).length).map(([name, show, color]) => <div key={name}><dt className="text-[13px] text-dim">{name}</dt><dd className={cn('text-[22px] font-semibold tracking-tight', color((left ?? total)))}>{show(left ?? total)}</dd>{left && <dd className="text-[12.5px] text-dim">{show(total, true) === '–' ? '' : `${show(total, true)} in all`}</dd>}</div>)}</dl>{run.list[0].year && <Periods run={run} out={out} cost={cost} />}</section>
      <Spread rows={rows.filter((_, i) => !out.has(stocks[i].symbol))} />
    </div>
    <section aria-label="Results" className="card flex min-h-[640px] flex-1 flex-col overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 p-3">
        {single && <Choice small label="Show" value={tab} onChange={setTab} options={[['trades', 'Every trade'], ['stocks', 'By stock']]} />}
        {!single && <Button kind="soft" disabled={asking} onClick={() => { setAsking(true); void withTrades(run).then(r => { if (r) setTab('trades'); }).finally(() => setAsking(false)); }}>Show every trade</Button>}
        <div className="relative w-56 max-sm:w-full"><Search size={15} className="absolute top-[9px] left-3 text-dim" /><input type="search" aria-label="Filter by name" placeholder="Filter by name" value={text} onChange={e => setText(e.target.value)} className="h-[34px] w-full rounded-full border bg-raise pr-8 pl-9 outline-none placeholder:text-dim focus:border-accent" />{text && <button type="button" aria-label="Clear the filter" onClick={() => setText('')} className="absolute top-[7px] right-2 grid size-5 place-items-center text-dim"><X size={14} /></button>}</div>
        <Button kind="soft" disabled={!filtered} onClick={clear}><X size={14} />Clear filters</Button>
        <Button kind="soft" disabled={!filtered && !sorting} onClick={() => { clear(); set(s => ({sorts: {...s.sorts, ...Object.fromEntries((['stocks', 'own'] as const).map(l => [l, {...s.sorts[l], by: []}]))}})); }}><X size={14} />Clear all</Button>
        {zero.length > 0 && <Button kind="soft" onClick={() => remove([...out, ...zero.map(s => s.symbol)])}>Remove {plural(zero.length, 'stock')} with 0% wins</Button>}
        {out.size > 0 && <Button kind="soft" onClick={() => remove([])}>Put all back</Button>}
        <p className="min-w-72 flex-1 px-1 text-[13px] text-dim">{tab === 'trades' ? 'Click a trade to see it on the chart.' : 'Results of stocks with few trades can be luck.'}{(zero.length > 0 || out.size > 0) && ` Taking out past losers always makes the past look better. ${out.size ? 'It doesn’t show that the strategy improved.' : `${few} of the stocks with 0% wins had fewer than 5 trades, which can be bad luck.`}`}</p></div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 pb-3"><Sorter list={tab === 'stocks' ? 'stocks' : 'own'} />
        {tab === 'stocks' && <div className="flex flex-wrap items-center gap-2 text-[13px] text-dim"><span aria-hidden>At least</span><NumberField key={run.id} hideLabel label="Fewest trades a stock needs" className="w-20" min={0} max={9999} step={5} whole value={least} onChange={v => set(s => ({least: {...s.least, [run.id]: v}}))} /><span aria-hidden>trades</span><span>{enough.length < keep.length ? `${enough.length} of ${plural(keep.length, 'stock')} shown` : ''}</span><span className="text-text">Win rate, average, long and short PF are {on ? `after ${cost}% costs` : 'before costs'}</span></div>}</div>
    {tab === 'trades' && single ? <OwnTrades run={run} keep={there} cost={on ? cost : 0} only={only} onOnly={setOnly} /> : <ByStock rows={rows} keep={enough} out={out} onToggle={s => { const next = new Set(out); if (!next.delete(s)) next.add(s); remove(next); }} />}
    </section>
  </>;
}
const Totals = (kept: number, traded: number): [name: string, show: (m: Measured, all?: boolean) => string, color: (m: Measured) => string][] => { const plain = () => ''; return [
  ['Trades', m => count(m.all.trades), plain], ['Win rate', m => showWin(m.all), plain], ['Average trade', m => pct(m.all.avg), m => tone(m.all.avg)], ['Stocks traded', (_, all) => count(all ? traded : kept), plain],
  ['PF before costs', m => showPf(m.before), m => good(m.before)], ['PF after costs', m => showPf(m.after), m => good(m.after)], ['Long PF', m => showPf(m.long), plain], ['Short PF', m => showPf(m.short), plain]]; };

/** The newest years on their own. Rules that were chosen by looking at the older ones often do worse here */
function Periods({run, out, cost}: {run: Run; out: Set<string>; cost: number}) {
  const {stocks} = theList(), parts = useMemo(() => {
    const to = +stocks.reduce((a, s) => (s.to > a ? s.to : a), '').slice(0, 4), old: number[] = [], recent: number[] = [];
    run.list.forEach((r, i) => { if (!out.has(stocks[i].symbol)) r.pct.forEach((p, k) => (r.year![k] >= to - 1 ? recent : old).push(p)); });
    return old.length && recent.length ? [[`Before ${to - 1}`, old], [`${to - 1} and ${to}`, recent]] as const : [];
  }, [run, out]);
  return parts.length > 0 && <div className="mt-4 grid grid-cols-2 gap-4 border-t pt-3 max-sm:grid-cols-1">{parts.map(([name, pcts]) => { const before = tally(pcts), after = tally(pcts, cost); return <p key={name}><b className="font-semibold">{name}</b> <span className="text-dim">{plural(before.trades, 'trade')}, PF {showPf(before)} before costs, {showPf(after)} after</span></p>; })}</div>;
}
/** How the stocks are spread by profit factor. The dividing line at 1 is where a stock breaks even. */
function Spread({rows}: {rows: Measured[]}) {
  const {bars, top, won, n} = useMemo(() => { const pf = rows.flatMap(r => (r.all.trades ? [r.all.pf] : [])), bars = new Array<number>(20).fill(0); for (const x of pf) bars[Math.min(19, Math.floor(x * 10 + 1e-9))]++; return {bars, top: Math.max(1, ...bars), won: pf.filter(x => x > 1).length, n: pf.length}; }, [rows]);
  return <section aria-label="Profit factor by stock" className="card flex min-h-44 flex-col p-5"><h2><b className="font-semibold">{won} of {n} stocks</b> <span className="text-dim">have a profit factor above 1</span></h2>
    <div className="mt-3 flex min-h-20 flex-1 items-end gap-[3px]">{bars.map((k, i) => <span key={i} title={`${plural(k, 'stock')} at ${i === 19 ? '1.9 or more' : `${(i / 10).toFixed(1)} to ${((i + 1) / 10).toFixed(1)}`}`} className="flex h-full flex-1 items-end"><span className="w-full rounded-[4px]" style={{height: k ? `max(4px, ${k / top * 100}%)` : 2, background: k ? (i < 10 ? 'var(--down)' : 'var(--up)') : 'var(--line)', opacity: k ? 0.5 + 0.5 * k / top : 1}} /></span>)}</div>
    <p className="mt-1.5 grid grid-cols-3 text-[12px] text-dim"><span>0</span><span className="text-center">1, breaks even</span><span className="text-right">1.9 or more</span></p></section>;
}

/** Half of the traded stocks have at least this many trades, so one with a single lucky trade isn't at the top */
const usualLeast = (run: Run) => { const n = run.list.flatMap(r => r.pct.length || []); return [100, 50, 20, 10, 5].find(k => n.filter(x => x >= k).length * 2 >= n.length) ?? 0; };
const useSort = (list: 'stocks' | 'own') => [useStore(s => s.sorts[list]), (next: Sorting) => set(s => ({sorts: {...s.sorts, [list]: next}}))] as const;
function Sorter({list}: {list: 'stocks' | 'own'}) { const [value, change] = useSort(list); return <SortBar plain={list === 'stocks' ? 'by name from A to Z' : 'by stock from A to Z, oldest trade first'} value={value} onChange={change} options={(list !== 'stocks' ? OwnColumns.map(c => ({name: c.name, up: c.left})) : StockSorts.map(name => ({name, up: name === 'Stock'})))} />; }
const StockSorts = ['Trades', 'Win rate', 'Average', 'PF before', 'PF after', 'Long PF', 'Short PF', 'Stock'];
interface Column<T> { name: string; left?: boolean; value: (x: T) => number | string; show: (x: T) => ReactNode; tone?: (x: T) => string }
/** A long table that only draws the rows in view. Click a heading to sort, with Shift to add it to the others. */
function Table<T>({columns, items, sort, onSort, rowKey, rowClass, rank, wide}: {columns: Column<T>[]; items: T[]; sort: Sorting; onSort: (s: Sorting) => void; rowKey: (x: T) => string; rowClass?: (x: T) => string; rank?: (x: T) => number; /** For many columns */ wide?: boolean}) {
  const box = useRef<HTMLDivElement>(null), sorted = useMemo(() => inOrder(items, columns, sort.by, sort.together, rank), [items, sort, columns]);
  const view = useVirtualizer({count: sorted.length, getScrollElement: () => box.current, estimateSize: () => 46, overscan: 12, getItemKey: i => rowKey(sorted[i])}), rows = view.getVirtualItems(), last = rows[rows.length - 1];
  useEffect(() => { box.current?.scrollTo({top: 0}); }, [sort]);
  return <div ref={box} className="min-h-0 flex-1 overflow-auto max-lg:h-[70vh] max-lg:flex-none"><table className={cn('w-full min-w-[940px] table-fixed border-separate border-spacing-0 text-right', wide && 'min-w-[1160px]')} aria-rowcount={sorted.length + 1}>
    <thead><tr>{columns.map((c, i) => { const n = sort.by.findIndex(b => b.name === c.name), used: By | undefined = sort.by[n]; return <th key={i} scope="col" aria-sort={used && (used.down ? 'descending' : 'ascending')} className={cn('sticky top-0 z-10 border-y bg-card p-0 font-normal', c.left && 'text-left', i === 0 && (wide ? 'w-[15%]' : 'w-[25%]'))}>
      {c.name && <button type="button" title="Click to sort. Shift + click to sort by this too" onClick={e => onSort({by: clicked(sort.by, c.name, !c.left, e.shiftKey), together: sort.together})} className={cn('flex h-9 w-full items-center justify-end gap-1 px-3 whitespace-nowrap text-dim hover:text-text', c.left && 'justify-start', i === 0 && 'pl-5', used && 'text-text')}>{c.name}{used && (used.down ? <ArrowDown size={13} className="shrink-0" /> : <ArrowUp size={13} className="shrink-0" />)}{used && sort.by.length > 1 && !sort.together && <span className="text-[11px] text-dim">{n + 1}</span>}</button>}</th>; })}</tr></thead>
    <tbody>{rows[0]?.start > 0 && <tr aria-hidden style={{height: rows[0].start}} />}
      {rows.map(r => { const x = sorted[r.index]; return <tr key={r.key} aria-rowindex={r.index + 2} className={cn('relative h-[46px] hover:bg-raise', rowClass?.(x))}>{columns.map((c, i) => <td key={i} className={cn('truncate border-b px-3', !c.name && 'px-1 pr-3', c.left && 'text-left', i === 0 && 'pl-5', c.tone?.(x))}>{c.show(x)}</td>)}</tr>; })}
      {last && view.getTotalSize() - last.end > 0 && <tr aria-hidden style={{height: view.getTotalSize() - last.end}} />}</tbody></table>
    {!sorted.length && <p className="p-4 text-dim">Nothing to show with this filter or this number of trades.</p>}</div>;
}
const Go = ({s, date, trade, children}: {s: StockInfo; date?: string; trade?: number; children: ReactNode}) => <Link href={chartPath(s.symbol, date, trade)} className="font-semibold after:absolute after:inset-0">{children}</Link>;

type StockRow = {s: StockInfo; m: Measured};
function ByStock({rows, keep, out, onToggle}: {rows: Measured[]; keep: number[]; out: Set<string>; onToggle: (symbol: string) => void}) {
  const stocks = theList().stocks, [sort, setSort] = useSort('stocks'), items = useMemo(() => keep.map(i => ({s: stocks[i], m: rows[i]})), [rows, keep]);
  const columns = useMemo<Column<StockRow>[]>(() => { const pf = (name: string, get: (m: Measured) => Tally): Column<StockRow> => ({name, value: r => (get(r.m).trades ? get(r.m).pf : -1), show: r => showPf(get(r.m)), tone: r => good(get(r.m))}); return [
    {name: 'Stock', left: true, value: r => r.s.symbol, show: r => <span className="flex items-center gap-2.5"><Badge symbol={r.s.symbol} size={28} /><Go s={r.s}>{r.s.symbol}</Go> <span className="truncate text-dim">{r.s.name === r.s.symbol ? '' : r.s.name}</span></span>},
    {name: 'Trades', value: r => r.m.all.trades, show: r => count(r.m.all.trades)}, {name: 'Win rate', value: r => r.m.all.win, show: r => showWin(r.m.all)}, {name: 'Average', value: r => r.m.all.avg, show: r => (r.m.all.trades ? pct(r.m.all.avg) : '–'), tone: r => tone(r.m.all.avg)},
    pf('PF before', m => m.before), pf('PF after', m => m.after), pf('Long PF', m => m.long), pf('Short PF', m => m.short),
    {name: '', value: () => 0, show: r => <button type="button" onClick={() => onToggle(r.s.symbol)} aria-label={`${out.has(r.s.symbol) ? 'Put back' : 'Remove'} ${r.s.symbol}`} className="relative z-[1] rounded-full px-2.5 py-1 text-dim hover:bg-hover hover:text-text">{out.has(r.s.symbol) ? 'Put back' : 'Remove'}</button>}]; }, [out, onToggle]);
  return <Table columns={columns} items={items} sort={sort} onSort={setSort} rowKey={r => r.s.symbol} rowClass={r => (out.has(r.s.symbol) ? '[&>td:not(:last-child)]:opacity-45' : '')} rank={r => (out.has(r.s.symbol) ? 4 : 0) + (r.m.all.trades ? 0 : 2)} />;
}
/** One trade of the person's own strategy: trade k of stock i */
interface OwnRow { s: StockInfo; i: number; k: number; r: number; long: boolean; d: Details }
const optional = (x: number) => (Number.isNaN(x) ? '–' : price(x)), exitOf = (x: OwnRow) => exitWords(x.d, x.k);
const OwnColumns: Column<OwnRow>[] = [
  {name: 'Stock', left: true, value: x => x.i, show: x => <span className="flex items-center gap-2.5"><Badge symbol={x.s.symbol} size={28} /><Go s={x.s} date={dateOf(x.d.entryTime[x.k])} trade={x.d.entryTime[x.k]}>{x.s.symbol}</Go></span>},
  {name: 'Date', value: x => Math.floor(x.d.entryTime[x.k] / 86_400), show: x => dayName(x.d.entryTime[x.k])}, {name: 'Result', value: x => x.r, show: x => pct(x.r), tone: x => tone(x.r)}, {name: 'Side', value: x => +x.long, show: x => (x.long ? 'Long' : 'Short')},
  {name: 'In', value: x => x.d.entryTime[x.k] % 86_400, show: x => clock(x.d.entryTime[x.k])}, {name: 'Entry', value: x => x.d.entry[x.k], show: x => price(x.d.entry[x.k])}, {name: 'Out', value: x => x.d.exitTime[x.k] % 86_400, show: x => clock(x.d.exitTime[x.k])}, {name: 'Exit', value: x => x.d.exit[x.k], show: x => price(x.d.exit[x.k])},
  {name: 'Why out', value: exitOf, show: x => <span title={exitOf(x)}>{exitOf(x)}</span>}, {name: 'Stop', value: x => x.d.stop[x.k] || 0, show: x => optional(x.d.stop[x.k])}, {name: 'Target', value: x => x.d.target[x.k] || 0, show: x => optional(x.d.target[x.k])}];
function OwnTrades({run, keep, cost, only: {side, won, why, year}, onOnly}: {run: Run; keep: number[]; cost: number; only: Only; onOnly: (o: Only) => void}) {
  const stocks = theList().stocks, [sort, setSort] = useSort('own'), change = (o: Partial<Only>) => onOnly({side, won, why, year, ...o});
  const all = useMemo(() => keep.flatMap(i => { const {pct, long, details: d} = run.list[i]; return d ? Array.from(pct, (p, k): OwnRow => ({s: stocks[i], i, k, r: p - cost, long: !!long[k], d})) : []; }), [run, keep, cost]);
  const years = useMemo(() => [...new Set(run.list.flatMap(o => [...new Set(o.year)]))].sort((a, b) => b - a), [run]), reasons = useMemo(() => [...new Set(all.map(exitOf))].sort(), [all]);
  const items = useMemo(() => all.filter(x => (side === 'all' || x.long === (side === 'long')) && (won === 'all' || x.r > 0 === (won === 'won')) && (why === 'all' || exitOf(x) === why) && (year === 'all' || run.list[x.i].year![x.k] === +year)), [all, side, won, why, year]);
  const t = useMemo(() => tally(items.map(x => x.r)), [items]), pick = 'h-[34px] w-auto rounded-full text-[13px]';
  return <><div className="flex flex-wrap items-center gap-2 px-3 pb-3">
    <Choice small label="Side" value={side} onChange={side => change({side})} options={[['all', 'Both'], ['long', 'Longs'], ['short', 'Shorts']]} />
    <Choice small label="Result" value={won} onChange={won => change({won})} options={[['all', 'All'], ['won', 'Winners'], ['lost', 'Losers']]} />
    <Select label="Year" className={pick} value={year} onChange={year => change({year})} options={[['all', 'Every year'], ...years.map((y): [string, string] => [String(y), String(y)])]} />
    <Select label="Why the trade ended" className={pick} value={why} onChange={why => change({why})} options={[['all', 'Every exit'], ...reasons.map((r): [string, string] => [r, r[0].toUpperCase() + r.slice(1)])]} />
    <p role="status" className="px-1 text-[13px]"><b className="font-semibold">{plural(t.trades, 'trade')}</b><span className="text-dim">, {showWin(t)} wins, PF {showPf(t)}, average {pct(t.avg)}{cost ? ` after ${cost}% costs` : ' before costs'}</span></p></div>
    <Table wide columns={OwnColumns} items={items} sort={sort} onSort={setSort} rowKey={x => `${x.i} ${x.k}`} /></>;
}
