import {Bell, ChevronDown, ChevronUp, Code, Eye as EyeIcon, EyeOff, Plus, SlidersHorizontal} from 'lucide-react';
import {ContextMenu as M} from 'radix-ui';
import {type ComponentProps, type ReactNode, type RefObject, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState} from 'react';
import {trendFor} from '@/engine/rules.js';
import {AlertFrames, type Condition, openAlertBox, stateOf, useAlerts} from '@/lib/alerts';
import {clock, dateOf, dayName, f1, f2, pct, price, signed, tone} from '@/lib/format';
import {alertOn, lineAlerts} from '@/lib/lines';
import {paperLines, usePaper} from '@/lib/paper';
import {type Layer, set, useSettings, useShownName, useStore} from '@/lib/store';
import {Strategies, TrendFrames, usesBreaks} from '@/lib/strategies';
import {DrawBar, DrawMenu} from '@/parts/DrawTools';
import {StudyRow} from '@/parts/Indicators';
import {cn} from '@/ui';
import {FilterId} from './studies';
import {ChartView, type Shown} from './view';

export function PriceChart({shown, ref}: {shown: Shown; ref: RefObject<ChartView | null>}) {
  const box = useRef<HTMLDivElement>(null), plus = useRef<HTMLButtonElement>(null), at = useRef<ChartView['cross']>(null), [spot, setSpot] = useState<ChartView['cross']>(null), [under, setUnder] = useState<ChartView['drawing']['under']>(null), watched = useAlerts(s => s.state === 'ready' || s.state === 'failed'), technical = useAlerts(s => !!s.view?.technical), view = useRef<ChartView | null>(null), [hover, setHover] = useState(-1), [, moved] = useState(0), theme = useStore(s => s.theme);
  useLayoutEffect(() => {
    const v = view.current = new ChartView(box.current!);
    v.onHover = setHover;
    v.onCross = () => {
      const el = plus.current, c = v.cross;
      if (!el) return;
      if (v.drawing.busy) { el.style.visibility = 'hidden'; return; }
      // Over the button itself the pointer has left the chart, and it must not vanish then
      if (!c) { setTimeout(() => { if (!v.cross && !el.matches(':hover')) el.style.visibility = 'hidden'; }, 60); return; }
      at.current = c; el.style.visibility = 'visible'; el.style.top = `${c.y - 11}px`; el.style.right = `${v.axis() + 2}px`;
    };
    v.drawing.onBusy = () => { if (v.drawing.busy && plus.current) plus.current.style.visibility = 'hidden'; };
    v.onMove = v.studies.onLayout = () => moved(n => n + 1);
    return () => { v.destroy(); view.current = null; };
  }, []);
  useImperativeHandle(ref, () => view.current!, []);
  useLayoutEffect(() => { view.current!.update(shown); }, [shown]);
  useEffect(() => { view.current!.theme(); }, [theme]);
  // As text, so that reading the alerts again without a change draws nothing
  const levels = useAlerts(s => (s.view?.alerts ?? []).filter(a => a.symbol === shown.stock.symbol && a.kind === 'price' && stateOf(a) === 'active').map(a => `${a.level}|${a.minutes ? `Alert, ${AlertFrames[a.minutes]} close` : 'Alert'}`).join(';'));
  useEffect(() => { view.current!.alerts(levels ? levels.split(';').map(x => { const [level, title] = x.split('|'); return [+level, title]; }) : []); }, [levels, theme]);
  const paper = usePaper(s => paperLines(s.view, shown.stock.symbol));
  useEffect(() => { view.current!.paper(paper ? JSON.parse(paper) : []); }, [paper, theme]);
  const drawn = useAlerts(s => lineAlerts(s.view?.alerts, shown.stock.symbol).filter(a => stateOf(a) === 'active').map(a => `${a.shape!.id} ${a.shape!.part}`).join(';'));
  useEffect(() => { view.current!.drawing.alerts(drawn ? drawn.split(';') : []); }, [drawn]);
  const {stock, frame} = shown, minutes = frame, tick = stock.tick || 0.05, level = (v: number) => +(Math.round(v / tick) * tick).toFixed(2);
  /** What an alert set at a place on the chart starts with */
  const here = (c: NonNullable<ChartView['cross']>): Partial<Condition> => (c.rsi ? {kind: 'rsi', level: Math.min(99, Math.max(1, Math.round(c.value))), direction: c.value >= 50 ? 'above' : 'below', length: c.rsi, minutes} : {kind: 'price', level: level(c.value)});
  const item = 'flex h-9 cursor-pointer items-center gap-2.5 rounded-xl px-2.5 outline-none data-highlighted:bg-hover';
  return <div className="absolute inset-0"><M.Root onOpenChange={o => { if (o) { setSpot(view.current?.cross ?? null); setUnder(view.current?.drawing.under ?? null); } }}>
    <M.Trigger asChild><div ref={box} className="absolute inset-0" onContextMenu={e => { if (!watched && !view.current?.drawing.under) e.preventDefault(); /* nothing to offer */ }} onPointerDown={e => { if (e.pointerType !== 'mouse') e.preventDefault(); /* a long press belongs to the chart's own crosshair */ }} /></M.Trigger>
    <M.Portal><M.Content collisionPadding={8} className="z-50 min-w-60 rounded-2xl border bg-card p-1.5 shadow-lift">
      {under && <DrawMenu symbol={stock.symbol} id={under.id} item={item} onCopy={() => view.current?.drawing.clone(under)} onAlert={watched ? alertOn : undefined} />}
      {watched && spot && (!spot.rsi || technical) && <M.Item className={cn(item, 'font-medium')} onSelect={() => openAlertBox(here(spot))}><Bell size={15} className="text-accent" /><span className="tabular-nums">Alert at {spot.rsi ? `RSI ${here(spot).level}` : price(here(spot).level!)}</span></M.Item>}
      {watched && technical && <>{spot && !spot.rsi && <M.Item className={item} onSelect={() => openAlertBox({...here(spot), minutes})}><Bell size={15} className="text-dim" /><span className="tabular-nums">When a candle closes beyond {price(here(spot).level!)}</span></M.Item>}
        <M.Separator className="mx-2.5 my-1.5 h-px bg-line" />
        {([['cpr', 'CPR'], ['rsi', 'RSI'], ['sma', 'moving average']] as const).map(([kind, name]) => <M.Item key={kind} className={item} onSelect={() => openAlertBox({kind, minutes})}><Bell size={15} className="text-dim" />Alert on the {name}</M.Item>)}</>}
      {watched && !technical && !spot && <M.Item className={item} onSelect={() => openAlertBox()}><Bell size={15} className="text-accent" />New alert</M.Item>}
    </M.Content></M.Portal></M.Root>
    {watched && <button ref={plus} type="button" aria-label="Set an alert here" title="Set an alert here" tabIndex={-1} style={{visibility: 'hidden'}} onClick={() => { if (at.current && (!at.current.rsi || technical)) openAlertBox(here(at.current)); }} onMouseLeave={e => { if (!view.current?.cross) e.currentTarget.style.visibility = 'hidden'; }} className="absolute z-10 grid size-[22px] place-items-center rounded-full border bg-card text-text shadow-lift hover:bg-accent hover:text-white [@media(hover:none)]:hidden"><Plus size={14} /></button>}<DrawBar symbol={stock.symbol} onCopy={d => view.current?.drawing.clone(d)} onAlert={watched ? alertOn : undefined} />{view.current && hover >= 0 && <Legend shown={shown} view={view.current} i={Math.min(hover, view.current.bars.length - 1)} technical={watched && technical} />}</div>;
}

/** What is on the chart, each with an eye to hide or show it, and its values at one candle */
function Legend({shown: {stock, frame, result, strategy, filters, show}, view, i, technical}: {shown: Shown; view: ChartView; i: number; /** Alerts on an RSI and an average are possible */ technical: boolean}) {
  const settings = useSettings(strategy === 'code' ? 'retest' : strategy), name = useShownName(), [open, setOpen] = useState(() => innerWidth >= 640), [seen] = useState(() => new Set<Layer>());
  const b = view.bars[i];
  if (!b) return null;
  const date = dateOf(b[0]), day = stock.days.find(d => d.date === date), before = i ? view.bars[i - 1][4] : b[1], change = b[4] - before, c = b[4] >= b[1] ? 'text-up' : 'text-down';
  const status = result.status.get(date), small = frame === 5, note = small && show.trades ? result.signals.get(b[0]) : undefined, fresh = small && usesBreaks(strategy) ? stock.breakAt.get(b[0]) : undefined;
  // The two that start switched off are listed once they are in use, and stay listed so they can be switched on again
  if (show.rsi || filters.rsi.on) seen.add('rsi');
  if (show.sma || filters.trend.on) seen.add('sma');
  const trend = small && seen.has('sma') ? trendFor(stock, filters.trend.minutes, filters.trend.length).get(b[0]) : undefined;
  const {studies} = view;
  return <><div className="pointer-events-none absolute top-3 left-3 z-10 max-w-[calc(100%-90px)] text-[13px] leading-[1.5] [text-shadow:0_0_4px_var(--card),0_0_2px_var(--card)]">
    <p className="flex flex-wrap gap-x-3 px-1.5 pb-1"><span>{dayName(b[0])}{frame !== 375 && ` ${clock(b[0])}`}</span>
      {(['Open', 'High', 'Low', 'Close'] as const).map((n, k) => <span key={n}><span className="text-dim">{n}</span> <span className={c}>{price(b[k + 1])}</span></span>)}
      <span className={tone(change)}>{signed(change)} ({pct(change / before * 100)})</span></p>
    {open && <>
      <Row layer="trades" name={name} strong more={strategy === 'code' ? <Eye label="Open the code" onClick={() => set({code: true, report: false})}><Code size={14} /></Eye> : <Eye label={`${name} settings`} onClick={() => set({panel: true, tab: 'strategy'})}><SlidersHorizontal size={14} /></Eye>}>
        <span className="text-dim max-sm:hidden">{strategy === 'code' ? 'Python' : Strategies[strategy].keys.map(k => settings[k]).join('  ')}</span></Row>
      <Row layer="cpr" name="CPR">{day?.pivot != null && <><span>{f2(day.width_pct!)}%</span><span className="text-tc">{price(day.cpr_top!)}</span><span className="text-dim">{price(day.pivot)}</span><span className="text-bc">{price(day.cpr_bottom!)}</span></>}</Row>
      {small && usesBreaks(strategy) && <Row layer="breaks" name="Breakouts">{fresh && <span className={fresh > 0 ? 'text-tc' : 'text-bc'}>{fresh > 0 ? 'Breakout here' : 'Breakdown here'}</span>}</Row>}
      <Row layer="volume" name="Volume"><span className={c}>{b[5] || date <= stock.info.to ? Volume.format(b[5]) : '–'}</span></Row>
      {seen.has('sma') && <Row layer="sma" name={`${TrendFrames[filters.trend.minutes]} SMA ${filters.trend.length}`}>{trend?.sma != null && <><span className="text-signal">{price(trend.sma)}</span><span className="text-dim max-sm:hidden">{trend.trend > 0 ? 'longs only' : trend.trend < 0 ? 'shorts only' : 'no trades'}{filters.trend.on ? '' : ' if the filter were on'}</span></>}</Row>}
      {seen.has('rsi') && !show.rsi && <Row layer="rsi" name={`RSI ${filters.rsi.length}, the filter’s`} />}
      {studies.items.filter(x => !x.study.pane).map(x => <StudyRow key={x.a.id} item={x} layer={studies} i={i} frame={frame} technical={technical} />)}
    </>}
    <button type="button" aria-expanded={open} aria-label={open ? 'Hide this list' : 'Show what is on the chart'} onClick={() => setOpen(!open)} className="pointer-events-auto mt-1 ml-1 grid h-5 w-8 place-items-center rounded-full bg-raise text-dim transition-colors hover:bg-hover hover:text-text">{open ? <ChevronUp size={14} /> : <ChevronDown size={14} />}</button>
    {show.trades && status && status !== 'Eligible' && <p className="px-1.5 pt-1 text-dim">Not traded: {status[0].toLowerCase()}{status.slice(1)}</p>}
    {show.trades && date > stock.info.to && <p className="px-1.5 pt-1 text-dim">Live candles. The strategy is tested up to {dayName(stock.info.to)}</p>}
    {note !== undefined && <p className="px-1.5 pt-1">{!fresh && <span className="text-signal">Setup </span>}<span className="text-dim">{note}</span></p>}
  </div>
  {/* Each pane under the prices has its own line at its top */}
  {studies.items.filter(x => x.study.pane && studies.tops[x.a.id] !== undefined).map(x => <div key={x.a.id} className="pointer-events-none absolute left-3 z-10 max-w-[calc(100%-90px)] text-[13px] leading-[1.5] [text-shadow:0_0_4px_var(--card),0_0_2px_var(--card)]" style={{top: studies.tops[x.a.id] + 4}}>
    {x.a.id === FilterId ? <Row layer="rsi" name={`RSI ${filters.rsi.length}, the filter’s`}>{Number.isFinite(studies.value(x, 0, i)) && <span>{f1(studies.value(x, 0, i))}</span>}</Row> : <StudyRow item={x} layer={studies} i={i} frame={frame} technical={technical} />}</div>)}</>;
}
const Volume = new Intl.NumberFormat('en-IN', {notation: 'compact', maximumFractionDigits: 2});
const Eye = ({label, ...p}: ComponentProps<'button'> & {label: string}) => <button type="button" aria-label={label} title={label} {...p} className="grid size-6 shrink-0 place-items-center rounded-full text-dim transition-colors hover:bg-hover hover:text-text" />;
function Row({layer, name, strong, more, children}: {layer: Layer; name: string; strong?: boolean; more?: ReactNode; children?: ReactNode}) {
  const on = useStore(s => s.show[layer]);
  return <div className="pointer-events-auto flex min-h-6 w-fit max-w-full items-center gap-x-1 rounded-full bg-card/55 pr-1 pl-1.5 transition-colors hover:bg-raise">
    <span className={cn('flex min-w-0 flex-wrap items-center gap-x-2.5 whitespace-pre transition-opacity', !on && 'opacity-45')}><span className={cn(strong && 'font-semibold')}>{name}</span>{on && children}</span>
    <Eye label={`${on ? 'Hide' : 'Show'} ${name}`} aria-pressed={on} onClick={() => set(s => ({show: {...s.show, [layer]: !on}}))}>{on ? <EyeIcon size={15} /> : <EyeOff size={15} />}</Eye>{more}</div>;
}
