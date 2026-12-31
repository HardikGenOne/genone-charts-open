import {ArrowDownRight, ArrowUpRight, ChevronRight} from 'lucide-react';
import {type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {Link, useLocation} from 'wouter';
import {HeroChart, lineOf, type Span, SpanNames, Spans} from '@/chart/HeroChart';
import {type Fresh, useBoard, useDays, useFreshList} from '@/lib/fresh';
import {useLive} from '@/lib/live';
import {useFeed} from '@/lib/quotes';
import {LiveDot, PriceTag, tradedAt, useOld} from '@/parts/LivePrice';
import {loadStock, type Stock, type StockInfo, stockOf, theList} from '@/lib/data';
import {count, dayName, f1, f2, longDay, pct, plural, price, tone} from '@/lib/format';
import {showPf, tally} from '@/lib/stats';
import {choose, toggleWatch, useSettings, useStore} from '@/lib/store';
import {chartPath, SearchBox, widthOf} from '@/parts/Search';
import {Badge, Button, Choice, cn, Spark, Star} from '@/ui';

const width = (s: StockInfo) => s.next[3];
/** Where the price is, against the CPR shown with it */
const side = (s: StockInfo) => (s.close > s.next[2] ? 'above' : s.close < s.next[0] ? 'below' : 'inside');
const Sides = {above: {name: 'Above its CPR', fill: 'var(--tc)', text: 'text-tc'}, inside: {name: 'Inside it', fill: 'var(--dim)', text: 'text-dim'}, below: {name: 'Below it', fill: 'var(--bc)', text: 'text-bc'}};
const trendOf = (v: number[]) => (v[v.length - 1] >= v[0] ? 'var(--up)' : 'var(--down)');
type Group = 'range' | 'narrow' | 'wide' | 'watch' | 'recent';

export function Home() {
  const all = useFreshList(), status = useFeed(f => f.status), {minWidth, maxWidth} = useSettings('retest') as {minWidth: number; maxWidth: number}, last = useStore(s => s.last), [picked, setPicked] = useState(() => (stockOf(last) ?? theList().stocks[0]).symbol), shown = all.find(s => s.symbol === picked)!;
  // Everything about the whole market is from one day, so old and new prices and CPRs are never mixed
  const board = useBoard(all), {day, stocks} = board, waiting = useDays(s => !s.key) && status !== 'off', behind = board.loaded < all.length * 0.95, today = stocks.some(s => s.cpr === 'today'), live = all.some(s => s.quote) && !behind;
  // The newest trade of any stock
  const at = tradedAt(all.flatMap(s => s.quote ?? []).reduce((a, q) => (q.traded > a.traded ? q : a), {traded: '1970-01-01T00:00:00Z', price: 0, stale: true}));
  useEffect(() => { document.title = 'GenOne Charts'; }, []);
  const byWidth = useMemo(() => [...stocks].sort((a, b) => width(a) - width(b)), [stocks]), inRange = useMemo(() => byWidth.filter(s => width(s) > minWidth && width(s) < maxWidth), [byWidth, minWidth, maxWidth]);
  return <div className="h-full overflow-y-auto"><div className="mx-auto max-w-[1440px] space-y-4 px-6 pt-6 pb-16 max-md:px-4 max-sm:space-y-3">
    <div className="flex flex-wrap items-center gap-x-8 gap-y-4 pb-2">
      <div className="mr-auto"><p className="mb-1 font-semibold text-accent md:hidden">GenOne Charts</p><h1 className="display text-[34px] max-sm:text-[28px]">Market overview</h1><p className="mt-1.5 text-dim" role="status">{live && status !== 'closed' ? <><LiveDot on={status === 'live'} className="mr-2.5" /><span className="tabular-nums">{status === 'live' ? 'Market live' : 'New prices are not arriving. The last ones are from'}{status === 'live' && ','} {longDay(day)}, {at}</span></> : `${live ? 'Last' : 'Closing'} prices on ${longDay(day)}`}{waiting ? '. Waiting for the price server, which can take a minute to wake' : behind && `. Loading ${longDay(board.newest)}, ${board.loaded} of ${all.length} stocks`}</p></div>
      <SearchBox big className="w-[360px] max-sm:w-full" />
    </div>
    <div className="grid grid-cols-[minmax(0,1fr)_minmax(320px,400px)] gap-4 max-lg:grid-cols-1">
      <Hero now={shown} />
      <Movers all={all} moved={board.moved} shown={picked} onShow={setPicked} day={behind || !live ? day : ''} />
    </div>
    <div className="grid grid-cols-3 gap-4 max-lg:grid-cols-2 max-sm:grid-cols-1 max-sm:gap-3">
      <InRange stocks={byWidth} n={inRange.length} from={minWidth} to={maxWidth} />
      <Breadth stocks={board.moved} day={live ? '' : day} />
      <Narrowest s={byWidth[0]} />
    </div>
    <Widths stocks={byWidth} from={minWidth} to={maxWidth} today={today} />
    <Levels all={all} byWidth={byWidth} inRange={inRange} today={today} />
  </div></div>;
}

/** One stock, large. The last one opened, until another is picked beside it. */
function Hero({now}: {now: Fresh}) {
  const info = stockOf(now.symbol)!, old = useOld(now.quote), [before, setBefore] = useState<number | null>(null);
  const [stock, setStock] = useState<Stock | null>(null), [failed, setFailed] = useState(false), [span, setSpan] = useState<Span>(5);
  useEffect(() => { let live = true; setFailed(false); loadStock(info).then(s => live && setStock(s), e => { console.error(e); if (live) setFailed(true); }); return () => { live = false; }; }, [info]);
  const ready = stock?.info === info ? stock : null, change = span === 1 ? now.change : ready && before ? (now.close / before - 1) * 100 : null;
  return <section aria-label={info.name} className="card lit flex h-[480px] flex-col overflow-hidden max-sm:h-[430px]">
    <div className="flex flex-wrap items-start gap-x-4 gap-y-3 p-6 pb-2 max-sm:p-4 max-sm:pb-0">
      <Badge symbol={info.symbol} size={52} />
      <div className="min-w-0 flex-1"><h2 className="flex items-center gap-2 text-[15px]"><span className="truncate font-medium">{info.name}</span>{info.name !== info.symbol && <span className="rounded-md bg-hover px-2 py-0.5 text-[12px] text-dim max-sm:hidden">{info.symbol}</span>}</h2>
        <p className="flex flex-wrap items-baseline gap-x-3"><span className={cn('display text-[34px] tabular-nums', old && 'text-dim')}>{price(now.close)}</span>{change !== null && <span className={cn('text-[16px] font-medium', tone(change))}>{pct(change)}</span>}<span className="text-dim">{SpanNames[span]}</span></p></div>
      <Link href={chartPath(info.symbol)} className="inline-flex h-10 items-center gap-1 rounded-full bg-button pr-3 pl-4 font-semibold text-button-ink transition-opacity hover:opacity-90">Open chart<ChevronRight size={17} /></Link>
    </div>
    <div className="relative min-h-0 flex-1">{ready && <Line stock={ready} span={span} onBefore={setBefore} />}{failed && <p role="alert" className="grid h-full place-items-center text-dim">{info.name} could not be loaded. Check that the website is still running.</p>}</div>
    <div className="px-6 pt-1 pb-4 max-sm:px-3"><Choice small label="Time span" value={span} onChange={setSpan} options={Spans} /></div>
  </section>;
}

/** The line of the main card. Its newest part comes from the same candles and live prices as the big chart. */
function Line({stock, span, onBefore}: {stock: Stock; span: Span; onBefore: (close: number) => void}) {
  const [moves, setMoves] = useState(0), {chart, state, why, retry} = useLive(stock, () => setMoves(n => n + 1)), {before} = useMemo(() => lineOf(chart, span), [chart, span]);
  useEffect(() => onBefore(before), [before, onBefore]);
  return <><HeroChart stock={chart} span={span} moves={moves} />
    {(state === 'loading' || state === 'failed') && <p role="status" title={why} className="absolute top-1 left-6 z-10 flex items-center gap-2 rounded-full bg-raise px-3 py-1.5 text-[13px] text-dim max-sm:left-3"><span className="max-sm:hidden">The line ends on {dayName(chart.info.to)}.</span>{state === 'loading' ? 'Loading newer days' : <>Newer days did not load<button type="button" onClick={retry} className="shrink-0 font-semibold text-text underline">Try again</button></>}</p>}</>;
}

/** day: said above the list when it is not today */
function Movers({all, moved, shown, onShow, day}: {all: Fresh[]; moved: Fresh[]; shown: string; onShow: (symbol: string) => void; day: string}) {
  const watch = useStore(s => s.watch), [tab, setTab] = useState<'up' | 'down' | 'watch'>('up');
  const list = useMemo(() => { if (tab === 'watch') return watch.flatMap(x => all.find(s => s.symbol === x) ?? []); const k = tab === 'up' ? -1 : 1; return moved.filter(s => k * s.change! < 0).sort((a, b) => k * (a.change! - b.change!)).slice(0, 25); }, [all, moved, tab, watch]);
  return <section aria-label="Movers" className="card flex h-[480px] flex-col overflow-hidden">
    <div className="p-4 pb-2"><Choice label="Movers" className="w-full [&>*]:flex-1" value={tab} onChange={setTab} options={[['up', 'Gainers'], ['down', 'Losers'], ['watch', 'Watchlist']]} />{day && tab !== 'watch' && <p className="px-2 pt-2.5 text-[13px] text-dim">At the close on {longDay(day)}</p>}</div>
    <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
      {list.map(s => <button key={s.symbol} type="button" aria-pressed={s.symbol === shown} onClick={() => onShow(s.symbol)} className={cn('flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-raise', s.symbol === shown && 'bg-raise')}>
        <Badge symbol={s.symbol} size={36} /><span className="min-w-0 flex-1"><b className="block truncate font-semibold">{s.symbol}</b><span className="block truncate text-[13px] text-dim">{s.name}</span></span>
        <PriceTag of={s} className="text-right" /></button>)}
      {!list.length && <p className="p-4 leading-relaxed text-dim">{tab === 'watch' ? 'Click the star beside any stock to keep it here.' : `No stock is ${tab} on this day.`}</p>}
    </div>
  </section>;
}

const Tile = ({title, children, className, onOpen}: {title: string; children: ReactNode; className?: string; onOpen?: () => void}) => <section className={cn('card relative flex h-[190px] flex-col overflow-hidden p-5', onOpen && 'transition-colors hover:border-dim', className)}>
  <h2 className="flex items-center justify-between text-dim">{onOpen ? <button type="button" onClick={onOpen} className="after:absolute after:inset-0">{title}</button> : title}{onOpen && <span aria-hidden className="-my-1 grid size-7 place-items-center rounded-full bg-hover text-text"><ArrowUpRight size={15} /></span>}</h2>{children}</section>;

function InRange({stocks, n, from, to}: {stocks: StockInfo[]; n: number; from: number; to: number}) {
  const less = stocks.filter(s => width(s) <= from).length, parts = [['Narrower', less, 'var(--hover)'], ['In range', n, 'var(--accent)'], ['Wider', stocks.length - n - less, 'var(--hover)']] as const;
  return <Tile title="CPR in your range" className="lit"><p className="mt-2 flex items-baseline gap-2"><span className="display text-[38px]">{n}</span><span className="text-dim">of {stocks.length} stocks, {f2(from)}% to {f2(to)}%</span></p>
    <div className="mt-auto"><div className="flex h-2.5 gap-1">{parts.map(([name, k, color]) => <span key={name} className="rounded-full" style={{flex: `${k} 0 4px`, background: color}} />)}</div>
      <p className="mt-2.5 flex justify-between text-[13px] text-dim">{parts.map(([name, k]) => <span key={name}>{name} <b className="font-semibold text-text">{k}</b></span>)}</p></div></Tile>;
}
function Breadth({stocks, day}: {stocks: StockInfo[]; day: string}) {
  const moves = stocks.flatMap(s => s.change ?? []), up = moves.filter(x => x > 0).length, down = moves.filter(x => x < 0).length;
  // Half a percent to a bar, everything beyond 4% in the outer ones
  const bars = Array.from({length: 16}, (_, i) => moves.filter(x => Math.max(0, Math.min(15, Math.floor(x * 2) + 8)) === i).length), top = Math.max(1, ...bars);
  return <Tile title={day ? `Stocks up and down, ${dayName(day)}` : 'Stocks up and down today'}><p className="mt-2 flex items-baseline gap-4"><span className="display flex items-center gap-1 text-[30px] text-up"><ArrowUpRight size={24} aria-label="Up" />{up}</span><span className="display flex items-center gap-1 text-[30px] text-down"><ArrowDownRight size={24} aria-label="Down" />{down}</span></p>
    <div className="mt-auto"><div role="img" aria-label={`${up} stocks rose and ${down} fell`} className="flex h-[46px] items-end gap-1">{bars.map((n, i) => <span key={i} className="flex-1 rounded-[4px]" style={{height: `${Math.max(4, n / top * 100)}%`, background: i < 8 ? 'var(--down)' : 'var(--up)', opacity: 0.45 + 0.55 * n / top}} />)}</div>
      <p className="mt-1.5 flex justify-between text-[12px] text-dim"><span>−4%</span><span>0%</span><span>+4%</span></p></div></Tile>;
}
function Narrowest({s}: {s: Fresh}) {
  const [, go] = useLocation();
  return <Tile title={s.cpr === 'today' ? 'Narrowest CPR today' : 'Narrowest next CPR'} onOpen={() => go(chartPath(s.symbol))}><div className="mt-3 flex items-center gap-3"><Badge symbol={s.symbol} size={38} /><div className="min-w-0 flex-1"><b className="block truncate font-semibold">{s.symbol}</b><span className="text-[13px] text-dim">{price(s.close)}</span></div><span className="display text-[24px]">{widthOf(s)}</span></div>
    <div className="-mx-5 mt-auto -mb-5"><Spark values={s.spark} color={trendOf(s.spark)} width={300} height={74} fill /></div></Tile>;
}

function Levels({all: every, byWidth, inRange, today}: {all: Fresh[]; byWidth: Fresh[]; inRange: Fresh[]; today: boolean}) {
  const of = (list: string[]) => list.flatMap(x => every.find(s => s.symbol === x) ?? []);
  const {watch, recent} = useStore(), [group, setGroup] = useState<Group>('range'), [all, setAll] = useState(false);
  const list = {range: inRange, narrow: byWidth, wide: [...byWidth].reverse(), watch: of(watch), recent: of(recent)}[group], rows = all ? list : list.slice(0, 15);
  return <section className="card overflow-hidden">
    <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 max-sm:px-4"><h2 className="display text-[18px]">{today ? 'Levels for today' : 'Levels for the next session'}</h2>
      <div className="max-w-full overflow-x-auto"><Choice small label="Which stocks" value={group} onChange={v => { setGroup(v); setAll(false); }} options={[['range', 'In your range'], ['narrow', 'Narrowest'], ['wide', 'Widest'], ['watch', 'Watchlist'], ['recent', 'Recent']]} /></div></div>
    {list.length ? <div className="overflow-x-auto"><table className="w-full min-w-[960px] text-right [&_td]:border-t [&_td]:py-2.5 [&_td]:pl-4 [&_td:last-child]:pr-6 [&_th]:py-2 [&_th]:pl-4 [&_th]:text-[13px] [&_th]:font-normal [&_th]:text-dim [&_th:last-child]:pr-6">
      <thead><tr><th className="text-left"><span className="ml-[86px]">Stock</span></th><th>Price</th><th>Day</th><th>Last 40 days</th><th>CPR width</th><th>Top</th><th>Pivot</th><th>Bottom</th><th>Price is</th></tr></thead>
      <tbody>{rows.map(s => { const at = side(s), on = watch.includes(s.symbol); return <tr key={s.symbol} className="relative transition-colors hover:bg-raise">
        <td className="max-w-80 text-left"><div className="flex items-center gap-2"><button type="button" aria-pressed={on} aria-label={`${s.symbol} in the watchlist`} onClick={() => toggleWatch(s.symbol)} className="relative z-10 grid size-8 shrink-0 place-items-center rounded-full hover:bg-hover"><Star on={on} /></button>
          <Badge symbol={s.symbol} size={34} /><span className="ml-1 min-w-0"><Link href={chartPath(s.symbol)} className="block font-semibold after:absolute after:inset-0">{s.symbol}</Link><span className="block truncate text-[13px] text-dim">{s.name}</span></span></div></td>
        <td className="font-medium">{price(s.close)}</td><td className={cn('font-medium', tone(s.change ?? 0))}>{s.change === null ? '–' : pct(s.change)}</td><td><span className="flex justify-end"><Spark values={s.spark} color={trendOf(s.spark)} /></span></td><td className="font-semibold">{widthOf(s)}</td>
        <td>{price(s.next[2])}</td><td className="text-dim">{price(s.next[1])}</td><td>{price(s.next[0])}</td><td><span className={cn('rounded-full bg-raise px-2.5 py-1 text-[13px] font-medium', Sides[at].text)}>{at}</span></td></tr>; })}</tbody></table></div>
      : <p className="border-t px-6 py-6 text-dim">{group === 'watch' ? 'Click the star beside any stock to keep it here.' : group === 'recent' ? 'Stocks you open will be listed here.' : 'No stock has a CPR in your range. Change the range in the break and retest settings on a chart.'}</p>}
    {!all && list.length > rows.length && <div className="border-t p-3 text-center"><Button kind="soft" onClick={() => setAll(true)}>Show all {plural(list.length, 'stock')}</Button></div>}
  </section>;
}

/** Every stock as one dot, placed by the width of its CPR. The range you trade is drawn as a CPR itself. */
function Widths({stocks, from, to, today}: {stocks: Fresh[]; from: number; to: number; today: boolean}) {
  const box = useRef<HTMLDivElement>(null), [w, setW] = useState(1000), [hit, setHit] = useState<number>(-1), [, go] = useLocation();
  useLayoutEffect(() => { setW(Math.floor(box.current!.clientWidth)); const o = new ResizeObserver(([e]) => setW(Math.floor(e.contentRect.width))); o.observe(box.current!); return () => o.disconnect(); }, []);
  const {dots, height, x, end} = useMemo(() => {
    const end = Math.max(1, Math.ceil(width(stocks[stocks.length - 1]) * 10) / 10), step = w < 600 ? 6.5 : 9.5, bins = Math.max(1, Math.floor(w / step)), used = new Map<number, number>(), r = step / 2 - 0.9;
    const raw = stocks.map(s => { const b = Math.min(bins - 1, Math.floor(width(s) / end * bins)), n = used.get(b) ?? 0; used.set(b, n + 1); return {s, x: (b + 0.5) * w / bins, n, r}; }), tall = Math.max(1, ...used.values()), height = tall * step + 34;
    return {dots: raw.map(d => ({...d, y: height - 24 - (d.n + 0.5) * step})), height, end, x: (v: number) => v / end * w};
  }, [stocks, w]);
  const near = (e: React.PointerEvent | React.MouseEvent) => { const b = box.current!.getBoundingClientRect(), px = e.clientX - b.left, py = e.clientY - b.top; let best = -1, d = 14 * 14; dots.forEach((q, i) => { const m = (q.x - px) ** 2 + (q.y - py) ** 2; if (m < d) { d = m; best = i; } }); return best; };
  const h = dots[hit], ticks = Array.from({length: Math.floor(end / (w < 600 ? 0.5 : 0.25)) + 1}, (_, i) => +(i * (w < 600 ? 0.5 : 0.25)).toFixed(2));
  return <figure className="card p-6 max-sm:p-4">
    <figcaption className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-dim"><span className="display mr-auto text-[18px] text-text">{today ? 'Width of every CPR today' : 'Width of every next CPR'}</span>{Object.values(Sides).map(s => <span key={s.name} className="flex items-center gap-1.5"><i aria-hidden className="size-2 rounded-full" style={{background: s.fill}} />{s.name}</span>)}</figcaption>
    <div ref={box} className={cn('relative', hit >= 0 && 'cursor-pointer')} style={{height}} onPointerMove={e => setHit(near(e))} onPointerLeave={() => setHit(-1)} onClick={e => { const i = near(e); if (i >= 0) go(chartPath(dots[i].s.symbol)); }}>
      {w > 0 && <svg width={w} height={height} role="img" aria-label={`CPR widths of ${stocks.length} stocks, from ${widthOf(stocks[0])} to ${widthOf(stocks[stocks.length - 1])}. The table below lists them.`}>
        <defs><linearGradient id="band"><stop stopColor="var(--tc)" stopOpacity=".2" /><stop offset="1" stopColor="var(--bc)" stopOpacity=".2" /></linearGradient></defs>
        <rect x={x(from)} width={Math.max(0, x(Math.min(to, end)) - x(from))} height={height - 24} fill="url(#band)" />
        <line x1={x(from)} x2={x(from)} y2={height - 24} stroke="var(--tc)" strokeWidth="2" /><line x1={x(Math.min(to, end))} x2={x(Math.min(to, end))} y2={height - 24} stroke="var(--bc)" strokeWidth="2" />
        <line x2={w} y1={height - 23.5} y2={height - 23.5} stroke="var(--line)" />
        {ticks.map(t => <text key={t} x={x(t)} y={height - 7} fill="var(--dim)" fontSize="12" textAnchor={t === 0 ? 'start' : x(t) > w - 20 ? 'end' : 'middle'}>{t}%</text>)}
        {dots.map((d, i) => <circle key={d.s.symbol} cx={d.x} cy={d.y} r={i === hit ? d.r + 2 : d.r} fill={Sides[side(d.s)].fill} opacity={width(d.s) > from && width(d.s) < to ? 1 : 0.45} />)}
      </svg>}
      {h && <div className="pointer-events-none absolute z-10 rounded-xl border bg-raise px-3 py-2 whitespace-nowrap shadow-lift" style={{top: Math.max(0, h.y - 62), ...(h.x > w / 2 ? {right: w - h.x + 10} : {left: h.x + 10})}}><b className="font-semibold">{h.s.symbol}</b> {price(h.s.close)}<br /><span className="text-dim">CPR {widthOf(h.s)}. {Sides[side(h.s)].name}</span></div>}
    </div>
  </figure>;
}
