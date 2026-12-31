import {Bell, BellPlus, BellRing, Pause, Pencil, Play, Trash2, X} from 'lucide-react';
import {Dialog} from 'radix-ui';
import {type ReactNode, useEffect, useMemo, useRef, useState} from 'react';
import {flushSync} from 'react-dom';
import {toast} from 'sonner';
import {Link} from 'wouter';
import {rsiOf} from '@/engine/rules.js';
import {addAlert, type Alert, AlertFrames, changeAlert, type Condition, type Direction, type Draft, fill, type Kind, type Line, openAlertBox, phrase, removeAlert, stateOf, useAlertBox, useAlerts} from '@/lib/alerts';
import {type Frame, regroup, type Stock, type StockInfo, stockOf} from '@/lib/data';
import {dateOf, dayName, f1, f2, price, seconds} from '@/lib/format';
import {useFresh} from '@/lib/fresh';
import {drawingsOf, useDraw} from '@/lib/drawings';
import {alertHere, flatOn, levelNow, lineNow, partsOf, shapeOf} from '@/lib/lines';
import {today} from '@/lib/market';
import {now as marketNow} from '@/lib/site';
import {useFilters, useStore} from '@/lib/store';
import {Badge, Button, Choice, cn, NumberField, Select, Tip} from '@/ui';
import {chartPath, cprName} from './Search';

const field = 'h-10 w-full rounded-xl border bg-raise px-3 outline-none transition-colors placeholder:text-dim hover:border-dim focus:border-accent', chip = 'rounded-full bg-raise px-2.5 py-1 text-[12.5px] text-dim transition-colors hover:bg-hover hover:text-text';
const Upper = (s: string) => s[0].toUpperCase() + s.slice(1);
export const failed = (e: Error) => { toast.error(e.message); };
const Kinds: [Kind, string][] = [['price', 'Price'], ['cpr', 'CPR'], ['rsi', 'RSI'], ['sma', 'Moving average (SMA)']], LineNames: [Line, string][] = [['top', 'CPR top'], ['pivot', 'Pivot'], ['bottom', 'CPR bottom']];

/** What the chart shows for an RSI or an average just now, the last candle included */
function valueNow(stock: Stock | undefined, kind: Kind, minutes: number, length: number): number | undefined {
  if (!stock || (kind !== 'rsi' && kind !== 'sma') || !(length > 1)) return;
  // The start of an RSI fades quickly, so a part of the candles gives the same value as all of them
  const wide = regroup(stock.bars.slice(-(length * 15 + 5) * Math.ceil(minutes / 5)), minutes as Frame).bars, bars = minutes === 375 && stock.daily ? wide.map(b => stock.daily!.get(dateOf(b[0])) ?? b) : wide;
  if (kind === 'rsi') return [...rsiOf(bars, length).values()].pop();
  return bars.length < length ? undefined : bars.slice(-length).reduce((n, b) => n + b[4], 0) / length;
}
const Close = 'T15:45:00+05:30', later = (days: number) => dateOf(seconds(today()) + days * 86400);

/** Sets a new alert on a stock, or changes one. For a price, whether it has to rise or fall follows from where it is now. */
export function AlertForm({info, alert, draft, stock, onDone}: {info: StockInfo; alert?: Alert; draft?: Draft; /** With its candles, the form can show values of now */ stock?: Stock; onDone?: () => void}) {
  const now = useFresh(info), technical = useAlerts(s => !!s.view?.technical), filters = useFilters(), frame = useStore(s => s.frame), from = alert ?? draft ?? {};
  const [kind, setKind] = useState<Kind>(from.kind ?? 'price'), [text, setText] = useState(from.level && from.kind !== 'rsi' ? String(from.level) : ''), [atClose, setAtClose] = useState(!!from.minutes), [minutes, setMinutes] = useState<number>(from.minutes ?? frame);
  // The lines drawn on this chart. Away from it, or in another browser, an alert keeps the line it has
  const drawings = useDraw(s => drawingsOf(info.symbol, s)), drawn = useAlerts(s => !!s.view?.lines), lines = useMemo(() => (stock && drawn ? drawings.toReversed().flatMap(d => partsOf(d).map(p => ({key: `${d.id} ${p.part}`, d, p}))) : []), [drawings, stock, drawn]);
  const old = alert?.shape, [key, setKey] = useState(old ? `${old.id} ${old.part}` : ''), chosen = lines.find(l => l.key === key) ?? (old ? undefined : lines.find(l => l.d.id === draft?.drawn) ?? lines[0]);
  const [way, setWay] = useState<Direction>(from.direction ?? 'above'), [line, setLine] = useState<Line>(from.line ?? 'top'), [rsi, setRsi] = useState(from.kind === 'rsi' && from.level ? from.level : filters.rsi.high), [length, setLength] = useState({rsi: from.kind === 'rsi' && from.length ? from.length : filters.rsi.length, sma: from.kind === 'sma' && from.length ? from.length : filters.trend.length});
  const [repeat, setRepeat] = useState(alert?.repeat ?? 'once'), [note, setNote] = useState(alert?.note ?? ''), [busy, setBusy] = useState(false), [why, setWhy] = useState(''), box = useRef<HTMLTextAreaElement>(null);
  const oldEnd = alert?.expires && Date.parse(alert.expires) > marketNow() ? dateOf(Date.parse(alert.expires) / 1000 + 19_800) : '', [ends, setEnds] = useState(oldEnd ? 'date' : 'never'), [date, setDate] = useState(oldEnd || later(7));
  const level = Math.round(+text.replaceAll(',', '') * 100) / 100, good = level > 0 && level < 1e7, same = good && Math.abs(level - now.close) < 0.005, away = (level / now.close - 1) * 100, tf = kind === 'cpr' && minutes === 375 ? 60 : minutes;
  const made = kind === 'line' && chosen && stock ? shapeOf(stock, chosen.d, chosen.p, atClose || !old ? tf : old.frame) : null, shape = made && old && made.id === old.id && made.part === old.part && made.sig === old.sig && made.frame === old.frame ? old : made ?? old ?? null, sloped = !!chosen && chosen.p.a[1] !== chosen.p.b[1];
  const lineLevel = shape ? (stock ? levelNow(shape, stock.bars) : lineNow(shape)) : 0, flat = kind === 'line' && !!stock && !!chosen && shape !== old && flatOn(stock, chosen.p, shape!.frame);
  const keep = alert?.kind === 'price' && kind === 'price' && level === alert.level;
  const want: Condition = kind === 'line' ? {kind, level: 0, direction: atClose ? way : shape === old && alert ? alert.direction : lineLevel > now.close ? 'above' : 'below', minutes: atClose ? shape?.frame ?? tf : null, length: null, line: null, shape}
    : kind === 'price' ? {kind, level, direction: keep ? alert.direction : level > now.close ? 'above' : 'below', minutes: atClose ? tf : null, length: null, line: null, shape: null}
    : kind === 'rsi' ? {kind, level: rsi, direction: way, minutes: tf, length: length.rsi, line: null, shape: null} : kind === 'sma' ? {kind, level: 0, direction: way, minutes: tf, length: length.sma, line: null, shape: null} : {kind, level: 0, direction: way, minutes: tf, length: null, line, shape: null};
  const moved = !alert || (Object.keys(want) as (keyof Condition)[]).some(k => want[k] !== alert[k]), ready = kind === 'line' ? !!shape && !flat : kind !== 'price' || (good && !(moved && same));
  const end = ends === 'never' ? null : (ends === 'today' ? today() : ends === 'week' ? later(7) : ends === 'month' ? later(30) : date) + Close, over = !!end && !(Date.parse(end) > marketNow());
  const change = <T,>(f: (v: T) => void) => (v: T) => { f(v); setWhy(''); };
  // Only the last candle moves between two looks, and the price moves with it
  const value = useMemo(() => valueNow(stock, kind, tf, kind === 'rsi' ? length.rsi : length.sma), [stock, kind, tf, length, now.close]);
  const against = kind === 'line' ? (atClose && shape ? lineLevel : undefined) : kind === 'rsi' ? rsi : kind === 'sma' ? value : kind === 'cpr' ? now.next[line === 'top' ? 2 : line === 'pivot' ? 1 : 0] : undefined, mine = kind === 'rsi' ? value : now.close, there = against !== undefined && mine !== undefined && kind !== 'price' && (way === 'above' ? mine > against : mine < against);
  const save = async () => {
    setBusy(true); setWhy('');
    try {
      const rest = {repeat, note: note.trim(), ...(technical && {expires: end})};
      if (alert) await changeAlert(alert.id, {...rest, ...(moved && want)}); else await addAlert({symbol: info.symbol, ...want, ...rest, expires: end});
      toast.success(`${alert ? 'Changed' : 'Alert set'}: ${info.symbol} ${phrase(want)}`);
      if (!alert) { setText(''); setNote(''); }
      onDone?.();
    } catch (e) { setWhy((e as Error).message); } finally { setBusy(false); }
  };
  const put = (word: string) => { const el = box.current, a = el?.selectionStart ?? note.length, b = el?.selectionEnd ?? a, next = note.slice(0, a) + word + note.slice(b); if (next.length > 500) return; flushSync(() => setNote(next)); el?.focus(); el?.setSelectionRange(a + word.length, a + word.length); };
  const problem = why || (kind === 'price' && !text ? '' : kind === 'price' && !good ? 'This is not a price.' : kind === 'price' && moved && same ? 'The price is there now. Choose another one.': flat ? 'Both ends of this line are in one candle on this timeframe. Choose a shorter one.' : over ? 'The last day is over. Choose a later one.' : '');
  return <form className="space-y-3" onSubmit={e => { e.preventDefault(); if (ready && !over && !busy) void save(); }}>
    {technical && <Select label="Alert on" value={kind} onChange={change(setKind)} options={lines.length || old ? [...Kinds, ['line', 'A line you drew']] : Kinds} className="h-10 font-semibold" />}
    {kind === 'price' && <>
      <label className="block"><span className="mb-1 flex justify-between text-[12.5px] text-dim"><span>Price</span><span className="tabular-nums">Now {price(now.close)}</span></span>
        <input value={text} onChange={e => { setText(e.target.value); setWhy(''); }} inputMode="decimal" autoComplete="off" autoFocus={!!alert} placeholder={price(now.close)} className={cn(field, 'text-[16px] font-semibold tabular-nums')} /></label>
      <div className="flex flex-wrap gap-1.5">{LineNames.toReversed().map(([k, name], i) => <button key={k} type="button" onClick={() => { setText(now.next[i].toFixed(2)); setWhy(''); }} title={cprName(now)} className={chip}>{name} <span className="text-text tabular-nums">{price(now.next[i])}</span></button>)}</div>
      {technical && <Choice small label="When" value={atClose ? 'close' : 'touch'} onChange={v => { setAtClose(v === 'close'); setWhy(''); }} options={[['touch', 'As soon as it is reached'], ['close', 'At candle close']]} className="w-full [&>*]:flex-1 [&>*]:px-1" />}</>}
    {kind === 'line' && <>
      {lines.length > 0 && chosen && <Select label="Line" value={chosen.key} onChange={change(setKey)} options={lines.map(l => { const s = shapeOf(stock!, l.d, l.p, tf); return [l.key, `${Upper(l.p.name.replace(/^the /, ''))}, now ${price(levelNow(s, stock!.bars))}`]; })} className="h-10" />}
      {!chosen && old && <p className="text-[13px] text-dim">{Upper(old.name)}, now {price(lineLevel)}. To change the line itself, move it on the chart where you drew it.</p>}
      <Choice small label="When" value={atClose ? 'close' : 'touch'} onChange={v => { if (v === 'close' && !atClose) setWay(lineLevel > now.close ? 'above' : 'below'); setAtClose(v === 'close'); setWhy(''); }} options={[['touch', 'As soon as it is touched'], ['close', 'At candle close']]} className="w-full [&>*]:flex-1 [&>*]:px-1" /></>}
    {kind === 'cpr' && <Choice small label="Line of the CPR" value={line} onChange={change(setLine)} options={LineNames} className="w-full [&>*]:flex-1 [&>*]:px-1" />}
    {kind !== 'price' && (kind !== 'line' || atClose) && <Choice small label="Direction" value={way} onChange={change(setWay)} options={kind === 'rsi' ? [['above', 'Rises above'], ['below', 'Falls below']] : [['above', 'Closes above'], ['below', 'Closes below']]} className="w-full [&>*]:flex-1" />}
    {kind === 'rsi' && <div className="grid grid-cols-2 gap-2"><NumberField label="RSI value" value={rsi} onChange={change(setRsi)} min={1} max={99} step={1} /><NumberField label="RSI length" value={length.rsi} onChange={v => setLength(l => ({...l, rsi: v}))} min={2} max={100} step={1} whole /></div>}
    {kind === 'sma' && <NumberField label="Candles in the average" value={length.sma} onChange={v => setLength(l => ({...l, sma: v}))} min={2} max={200} step={1} whole />}
    {((kind !== 'price' && kind !== 'line') || (atClose && (kind === 'price' || !!chosen))) && <Choice small label="Timeframe" value={tf} onChange={change(setMinutes)} options={Object.entries(AlertFrames).filter(([m]) => kind !== 'cpr' || +m < 375).map(([m, name]) => [+m, name] as const)} className="w-full [&>*]:flex-1" />}
    <Choice small label="How often" value={repeat} onChange={setRepeat} options={[['once', 'Only once'], ['every', 'Every time']]} className="w-full [&>*]:flex-1" />
    {technical && <div className="flex gap-2"><Select label="Ends" value={ends} onChange={setEnds} options={[['never', 'No end date'], ...(Date.parse(today() + Close) > marketNow() || ends === 'today' ? [['today', 'Ends today'] as [string, string]] : []), ['week', 'Ends in a week'], ['month', 'Ends in a month'], ['date', 'Ends on a date']]} className="h-10" />
      {ends === 'date' && <input type="date" aria-label="Last day" value={date} min={today()} max={later(365)} onChange={e => setDate(e.target.value)} className={field} />}</div>}
    <div><label className="block"><span className="mb-1 block text-[12.5px] text-dim">Your message, sent with the alert</span><textarea ref={box} rows={2} value={note} maxLength={technical ? 500 : 200} onChange={e => setNote(e.target.value)} placeholder="Optional" className={cn(field, 'block h-auto min-h-16 resize-y py-2')} /></label>
      {technical && <div className="mt-1.5 flex flex-wrap items-center gap-1.5">{[['{stock}', 'Stock'], ['{price}', 'Price'], ['{time}', 'Time']].map(([word, name]) => <button key={word} type="button" onClick={() => put(word)} title={`Puts ${word} into the message, which becomes the real value`} className={chip}>+ {name}</button>)}</div>}
      {technical && note.includes('{') && <p className="mt-1.5 text-[12.5px] break-words whitespace-pre-wrap text-dim">For example: {fill(note, info.symbol, kind === 'price' && good ? level : kind === 'line' ? lineLevel : now.close, '10:35')}</p>}</div>
    <p role={problem ? 'alert' : undefined} className={cn('min-h-[1.5em] text-[13px]', problem ? 'text-down' : 'text-dim')}>{problem || (kind === 'price' && !text ? 'Type a price, or choose a level.' : <>When {info.symbol} <b className="font-semibold text-text">{phrase(want)}</b>{kind === 'line' && !atClose ? `. It is at ${price(lineLevel)} now, and the price is ${price(now.close)}.` : kind === 'price' ? moved && `, ${f2(Math.abs(away))}% ${away > 0 ? 'above' : 'below'} the price now` : against !== undefined && mine !== undefined && `. ${kind === 'rsi' ? `It is ${f1(mine)} now` : `That is ${price(against)} now, and the price is ${price(mine)}`}${there ? `, so it has to go back ${way === 'above' ? 'below' : 'above'} first` : ''}.`}{kind === 'line' && sloped && ' The alert keeps following the line after its end.'}</>)}</p>
    <Button type="submit" kind="main" className="h-10 w-full" disabled={!ready || over || busy}><Bell size={16} />{busy ? 'Saving…' : alert ? 'Save changes' : 'Set alert'}</Button>
  </form>;
}

const Icon = ({label, children, onClick}: {label: string; children: ReactNode; onClick?: () => void}) => <Tip text={label}><button type="button" aria-label={label} onClick={onClick} className="grid size-8 shrink-0 place-items-center rounded-full text-dim transition-colors hover:bg-hover hover:text-text">{children}</button></Tip>;
/** One alert, with how far the price is from it */
export function AlertRow({alert: a, small, stock}: {alert: Alert; small?: boolean; stock?: Stock}) {
  const info = stockOf(a.symbol), [open, setOpen] = useState(false), state = stateOf(a);
  if (!info) return null;
  return <div className={cn('group', !small && 'border-t first:border-t-0')}>
    <div className={cn('flex items-center gap-3', small ? 'py-1.5' : 'px-5 py-3 max-sm:px-3')}>
      {!small && <Link href={chartPath(a.symbol)} className="shrink-0" aria-label={`Open the chart of ${a.symbol}`}><Badge symbol={a.symbol} size={36} /></Link>}
      <span className={cn('min-w-0 flex-1', state !== 'active' && 'opacity-60')}>
        <span className="block truncate tabular-nums">{small ? Upper(phrase(a)) : <><Link href={chartPath(a.symbol)} className="font-semibold hover:underline">{a.symbol}</Link> {phrase(a)}</>}</span>
        <span className="block truncate text-[12.5px] text-dim">{state === 'done' ? 'Went off' : state === 'paused' ? 'Paused' : state === 'ended' ? `Ended on ${endOf(a)}` : <Away info={info} alert={a} />}{a.repeat === 'every' && ', every time'}{state === 'active' && a.expires && `, until ${endOf(a)}`}{a.note && ` · ${a.note}`}</span></span>
      <span className="flex shrink-0">
        {state === 'active' ? <Icon label="Pause" onClick={() => void changeAlert(a.id, {active: false}).catch(failed)}><Pause size={15} /></Icon> : <Icon label="Watch again" onClick={() => void changeAlert(a.id, {active: true}).catch(failed)}><Play size={15} /></Icon>}
        <Icon label="Change" onClick={() => setOpen(!open)}><Pencil size={15} /></Icon>
        <Icon label="Delete" onClick={() => void removeAlert(a.id).then(() => toast(`Deleted: ${a.symbol} ${phrase(a)}`, {action: {label: 'Undo', onClick: () => void addAlert(a).catch(failed)}}), failed)}><Trash2 size={15} /></Icon></span>
    </div>
    {open && <div className={cn(small ? 'pb-3' : 'px-5 pb-5 max-sm:px-3 sm:pl-[68px]')}><div className="max-w-sm"><AlertForm info={info} alert={a} stock={stock} onDone={() => setOpen(false)} /></div></div>}
  </div>;
}
const endOf = (a: Alert) => dayName(Date.parse(a.expires!) / 1000 + 19_800);
function Away({info, alert}: {info: StockInfo; alert: Alert}) {
  const {close} = useFresh(info);
  return <span className="tabular-nums">{!alert.armed ? 'Went off, waits until the price has moved back 0.2%' : alert.shape ? `Line at ${price(lineNow(alert.shape))}, price ${price(close)}` : alert.kind === 'price' ? `Now ${price(close)}, ${f2(Math.abs(alert.level / close - 1) * 100)}% away` : `Price now ${price(close)}`}</span>;
}

/** The bell above a chart. It opens the window for a new alert */
export function AlertButton({info}: {info: StockInfo}) {
  const {state, view} = useAlerts(), on = view?.alerts.filter(a => a.symbol === info.symbol && stateOf(a) === 'active').length ?? 0, off = state === 'off' || state === 'starting';
  useEffect(() => {
    if (off) return;
    // As on TradingView. By its place on the keyboard, because with Alt a Mac types another letter
    const key = (e: KeyboardEvent) => { if (e.altKey && !e.metaKey && !e.ctrlKey && e.code === 'KeyA' && !document.querySelector('[role=dialog],[role=menu],[role=listbox]') && !(e.target as HTMLElement).closest('input,textarea,[contenteditable]')) { e.preventDefault(); alertHere(info.symbol); } };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [off, info.symbol]);
  if (off) return null;
  return <Tip text="Set an alert on this stock (Alt + A)"><Button kind="quiet" onClick={() => alertHere(info.symbol)}>{on ? <BellRing size={16} className="text-accent" /> : <BellPlus size={16} />}Alert{on > 0 && <span className="text-text tabular-nums">{on}</span>}</Button></Tip>;
}
/** The window for alerts on the chart's stock: a new one, and the ones it has */
export function AlertBox({stock}: {stock: Stock}) {
  const {draft} = useAlertBox(), {state, view} = useAlerts(), {info} = stock, own = view?.alerts.filter(a => a.symbol === info.symbol && a.status !== 'done') ?? [], close = () => useAlertBox.setState({draft: null});
  useEffect(() => close, [info.symbol]);
  return <Dialog.Root open={!!draft} onOpenChange={o => { if (!o) close(); }}><Dialog.Portal>
    <Dialog.Overlay className="fixed inset-0 z-40 bg-black/35" />
    <Dialog.Content aria-describedby={undefined} onOpenAutoFocus={e => { e.preventDefault(); const el = e.currentTarget as HTMLElement; (matchMedia('(hover:hover)').matches && el.querySelector<HTMLElement>('input[inputmode=decimal][placeholder]') || el).focus(); }} className="fixed top-1/2 left-1/2 z-40 max-h-[calc(100dvh-24px)] w-[min(420px,calc(100vw-24px))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-3xl border bg-card p-5 shadow-lift outline-none">
      <div className="mb-3 flex items-center gap-3"><Badge symbol={info.symbol} size={30} /><Dialog.Title className="display flex-1 truncate text-[18px]">Alert on {info.symbol}</Dialog.Title><Dialog.Close asChild><Button kind="quiet" className="w-8 px-0" aria-label="Close"><X size={17} /></Button></Dialog.Close></div>
      {state === 'failed' && !view ? <p className="text-dim">Alerts can’t be reached just now.</p> : draft?.drawn && !view?.lines ? <div role="status" className="space-y-3"><p className="font-semibold">Alerts on drawings are not switched on yet</p>
        <p className="text-dim">The alerts engine needs its new version first. In <a href="https://dashboard.render.com" target="_blank" rel="noreferrer" className="text-text underline">Render</a>, open <b className="text-text">genone-alerts</b>, choose <b className="text-text">Manual Deploy</b> and then <b className="text-text">Deploy latest commit</b>. A minute or two later you can set the alert here.</p>
        <Button kind="soft" className="h-10 w-full" onClick={() => openAlertBox({kind: 'price'})}>Set a price alert instead</Button></div>
        : draft && <><AlertForm info={info} draft={draft} stock={stock} onDone={close} />{view && !view.lines && <p className="mt-3 text-[12.5px] text-dim">Alerts on the CPR, RSI, moving averages and drawings appear here once the alerts engine on Render has its new version.</p>}</>}
      {own.length > 0 && <section className="mt-5 border-t pt-3"><h3 className="mb-1 text-[12.5px] text-dim">Alerts on {info.symbol}</h3>{own.map(a => <AlertRow key={a.id} alert={a} small stock={stock} />)}</section>}
    </Dialog.Content></Dialog.Portal></Dialog.Root>;
}
