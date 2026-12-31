// Adding indicators to the chart, their settings, and their lines in the list on the chart
import {Command} from 'cmdk';
import {Bell, Check, Eye, EyeOff, Plus, RotateCcw, SlidersHorizontal, SquareFunction, Trash2, X} from 'lucide-react';
import {Dialog, Popover as P} from 'radix-ui';
import {type ComponentProps, type ReactNode, useEffect, useMemo, useState} from 'react';
import {type Item, type StudyLayer, written} from '@/chart/studies';
import {type Group, startOf, StudyIds, type StudyId, studyOf} from '@/engine/indicators';
import {openAlertBox} from '@/lib/alerts';
import {InkNames, Inks} from '@/lib/drawings';
import {add, type Added, drop, dropAll, edit, type Look, lookOf, style, titleOf, twoColours, useIndicators} from '@/lib/indicators';
import {Button, cn, NumberField, Select, Switch, Tip} from '@/ui';

const open = () => useIndicators.setState({open: true}), settings = (id: string | null) => useIndicators.setState({editing: id});
export function IndicatorButton() {
  const n = useIndicators(s => s.list.length);
  useEffect(() => {
    // By its place on the keyboard, because with Alt a Mac types another letter
    const key = (e: KeyboardEvent) => { if (e.altKey && !e.metaKey && !e.ctrlKey && e.code === 'KeyI' && !document.querySelector('[role=dialog],[role=menu],[role=listbox]') && !(e.target as HTMLElement).closest('input,textarea,[contenteditable]')) { e.preventDefault(); open(); } };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, []);
  return <Tip text="Add indicators (Alt + I)"><Button kind="quiet" onClick={open}><SquareFunction size={16} />Indicators{n > 0 && <span className="text-text tabular-nums">{n}</span>}</Button></Tip>;
}
export const IndicatorBoxes = ({frame}: {frame: number}) => <><Picker /><Settings frame={frame} /></>;

// ───── The list to add from ─────
const Groups: Group[] = ['Averages', 'Trend', 'Bands and channels', 'Levels', 'Momentum', 'Volatility', 'Volume'], Popular: StudyId[] = ['ema', 'sma', 'rsi', 'macd', 'vwap', 'bollinger', 'supertrend'];
const flat = (s: string) => s.toLowerCase().replace(/[^a-z0-9%+]+/g, ' ').trim();
const texts = new Map(StudyIds.map(id => { const s = studyOf(id); return [id, {name: flat(s.name), short: flat(s.short ?? s.name), all: ` ${flat([s.name, s.short, s.group, s.what, s.also].join(' '))}`}]; }));
/** Best matches first: the short name, the start of a name, then every word anywhere */
function find(text: string): StudyId[] {
  const q = flat(text), parts = q.split(' '), rank = (id: StudyId) => { const t = texts.get(id)!; return t.short === q ? 0 : t.short.startsWith(q) || t.name.startsWith(q) ? 1 : parts.every(p => ` ${t.name}`.includes(' ' + p)) ? 2 : parts.every(p => t.all.includes(' ' + p)) ? 3 : 9; };
  return StudyIds.map(id => [rank(id), id] as const).filter(x => x[0] < 9).sort((a, b) => a[0] - b[0]).map(x => x[1]);
}
function Picker() {
  const {open, list} = useIndicators(), [text, setText] = useState(''), [group, setGroup] = useState<Group | 'All'>('All'), found = useMemo(() => find(text), [text]);
  useEffect(() => { if (open) { setText(''); setGroup('All'); } }, [open]);
  const counts = new Map<StudyId, number>();
  for (const a of list) counts.set(a.kind, (counts.get(a.kind) ?? 0) + 1);
  const row = (id: StudyId, key = '') => { const s = studyOf(id), n = counts.get(id); return <Command.Item key={key + id} value={key + id} onSelect={() => add(id)} className="group mx-2 flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2 data-[selected=true]:bg-raise">
    <span className="min-w-0 flex-1"><span className="block truncate font-medium">{s.name}</span><span className="block truncate text-[12.5px] text-dim">{s.what}{s.pane ? '' : '. On the prices'}</span></span>
    {n ? <span className="flex shrink-0 items-center gap-1 text-[12.5px] text-up"><Check size={14} />{n > 1 ? `${n} on the chart` : 'On the chart'}</span> : null}<Plus size={16} aria-hidden className="shrink-0 text-dim group-data-[selected=true]:text-text" /></Command.Item>; };
  const heading = '[&_[cmdk-group-heading]]:px-5 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-[12.5px] [&_[cmdk-group-heading]]:text-dim';
  return <Dialog.Root open={open} onOpenChange={o => useIndicators.setState({open: o})}><Dialog.Portal>
    <Dialog.Overlay className="fixed inset-0 z-40 bg-black/35" />
    <Dialog.Content aria-describedby={undefined} className="fixed top-[7vh] left-1/2 z-50 flex max-h-[86dvh] w-[min(600px,calc(100vw-24px))] -translate-x-1/2 flex-col overflow-hidden rounded-3xl border bg-card shadow-lift outline-none">
      <Dialog.Title className="sr-only">Add indicators</Dialog.Title>
      <Command shouldFilter={false} loop label="Indicators" className="flex min-h-0 flex-1 flex-col">
        <div className="flex items-center border-b pr-3"><Command.Input autoFocus value={text} onValueChange={setText} placeholder="Search indicators" className="h-15 min-w-0 flex-1 bg-transparent px-5 text-[18px] outline-none placeholder:text-dim" /><Dialog.Close asChild><Button kind="quiet" className="w-8 px-0" aria-label="Close"><X size={17} /></Button></Dialog.Close></div>
        {!text.trim() && <div role="group" aria-label="Kinds" className="flex shrink-0 gap-1 overflow-x-auto px-3 pt-2.5 [scrollbar-width:none]">{(['All', ...Groups] as const).map(g => <Button key={g} kind="quiet" on={group === g} className="h-7 px-2.5 text-[13px]" onClick={() => setGroup(g)}>{g}</Button>)}</div>}
        <Command.List key={text + group} className={cn('h-[min(500px,58vh)] overflow-y-auto pb-2', text.trim() && 'pt-2', heading)}>
          <Command.Empty className="px-5 py-6 text-dim">No indicator matches “{text}”. Try a short name such as EMA, or a word such as volume.</Command.Empty>
          {text.trim() ? found.map(id => row(id)) : <>
            {group === 'All' && <Command.Group heading="Used most">{Popular.map(id => row(id, 'p:'))}</Command.Group>}
            {Groups.filter(g => group === 'All' || g === group).map(g => <Command.Group key={g} heading={g}>{StudyIds.filter(id => studyOf(id).group === g).map(id => row(id))}</Command.Group>)}</>}
        </Command.List>
      </Command>
      {list.length > 0 && <section aria-label="On the chart" className="shrink-0 border-t px-4 py-3"><div className="mb-1.5 flex items-center justify-between text-[12.5px] text-dim"><h3>On the chart</h3><button type="button" onClick={dropAll} className="hover:text-text">Remove all</button></div>
        <div className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto">{list.map(a => <span key={a.id} className="flex h-7 items-center rounded-full bg-raise text-[13px]"><button type="button" title="Settings" onClick={() => useIndicators.setState({open: false, editing: a.id})} className="h-full rounded-l-full pr-1 pl-3 hover:text-accent">{titleOf(a)}</button><button type="button" aria-label={`Remove ${titleOf(a)}`} onClick={() => drop(a)} className="grid h-full w-7 place-items-center rounded-r-full text-dim hover:text-down"><X size={13} /></button></span>)}</div></section>}
    </Dialog.Content></Dialog.Portal></Dialog.Root>;
}

// ───── Settings of one ─────
const Dashes = ['Solid', 'Dashed', 'Dotted'];
function LookButton({look, onChange, name, marks}: {look: Look; onChange: (to: Partial<Look>) => void; name: string; /** Dots and arrows have no pattern */ marks: boolean}) {
  const dot = (i: Look['ink']) => <span className="block size-4 rounded-full ring-1 ring-line" style={{background: `var(--${i})`}} />, small = 'size-8 px-0', dash = (d: number) => <svg width="26" height="10" aria-hidden><path d="M2 5h22" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeDasharray={['', '5 4', '.1 4'][d]} /></svg>;
  return <P.Root><P.Trigger asChild><Button kind="soft" className="px-2.5" aria-label={`Colour and line of ${name}`}>{dot(look.ink)}<svg width="26" height="10" aria-hidden style={{color: `var(--${look.ink})`}}><path d="M2 5h22" stroke="currentColor" strokeWidth={look.width} strokeLinecap="round" strokeDasharray={marks ? '.1 7' : ['', '5 4', '.1 5'][look.dash]} /></svg></Button></P.Trigger>
    <P.Portal><P.Content align="end" sideOffset={6} collisionPadding={8} className="z-50 rounded-2xl border bg-card p-2 shadow-lift">
      <div className="grid grid-cols-4 gap-1">{Inks.map(i => <Button key={i} kind="quiet" on={look.ink === i} className={small} aria-label={InkNames[i]} title={InkNames[i]} onClick={() => onChange({ink: i})}>{dot(i)}</Button>)}</div>
      <div className="mt-1.5 flex gap-1 border-t pt-1.5">{[1, 2, 3, 4].map(w => <Button key={w} kind="quiet" on={look.width === w} className={small} aria-label={`Width ${w}`} onClick={() => onChange({width: w})}><span className="block w-4 rounded-full bg-current" style={{height: w}} /></Button>)}</div>
      {!marks && <div className="mt-1.5 flex gap-1 border-t pt-1.5">{([0, 1, 2] as const).map(d => <Button key={d} kind="quiet" on={look.dash === d} className="flex-1 px-1" aria-label={Dashes[d]} title={Dashes[d]} onClick={() => onChange({dash: d})}>{dash(d)}</Button>)}</div>}
    </P.Content></P.Portal></P.Root>;
}
/** Changes show on the chart at once, which stays visible beside the window */
function Settings({frame}: {frame: number}) {
  const a = useIndicators(s => s.list.find(x => x.id === s.editing)), close = () => settings(null);
  return <Dialog.Root open={!!a} onOpenChange={o => { if (!o) close(); }}><Dialog.Portal>
    <Dialog.Overlay className="fixed inset-0 z-40" />
    {a && <Dialog.Content aria-describedby={undefined} onOpenAutoFocus={e => { e.preventDefault(); (e.currentTarget as HTMLElement).focus(); }} className="fixed top-20 right-4 z-40 max-h-[calc(100dvh-100px)] w-[min(340px,calc(100vw-24px))] overflow-y-auto rounded-3xl border bg-card p-5 shadow-lift outline-none max-sm:top-auto max-sm:right-3 max-sm:bottom-3 max-sm:max-h-[60dvh]"><Form key={a.id} a={a} frame={frame} onDone={close} /></Dialog.Content>}
  </Dialog.Portal></Dialog.Root>;
}
function Form({a, frame, onDone}: {a: Added; frame: number; onDone: () => void}) {
  const s = studyOf(a.kind), start = startOf(a.kind), changed = !!a.looks || s.inputs.some(i => a.params[i.key] !== start[i.key]), put = (key: string, v: number | string) => edit(a.id, {params: {...a.params, [key]: v}}), why = s.problem?.(a.params, frame);
  return <>
    <div className="flex items-start gap-2"><Dialog.Title className="display flex-1 text-[17px]">{s.name}</Dialog.Title><Dialog.Close asChild><Button kind="quiet" className="-mt-1 -mr-2 w-8 px-0" aria-label="Close"><X size={17} /></Button></Dialog.Close></div>
    <p className="mt-1 text-[12.5px] text-dim">{s.what}</p>
    {why && <p role="status" className="mt-2 text-[12.5px] text-signal">Nothing to see here: {why}.</p>}
    {s.inputs.length > 0 && <div className="mt-4 grid grid-cols-2 gap-x-3 gap-y-2.5">{s.inputs.map(i => i.options
      ? <div key={i.key} className={cn(i.options.some(o => o[1].length > 12) && 'col-span-2')}><span className="mb-1 block text-[12.5px] text-dim">{i.label}</span><Select label={i.label} value={String(a.params[i.key])} onChange={v => put(i.key, v)} options={i.options} /></div>
      : <NumberField key={i.key} label={i.label} value={a.params[i.key] as number} min={i.min!} max={i.max!} step={i.step!} whole={i.whole} onChange={v => put(i.key, v)}
        problem={i.key === 'low' ? v => (v >= +a.params.high ? 'Must be below the upper line' : '') : i.key === 'high' ? v => (v <= +a.params.low ? 'Must be above the lower line' : '') : undefined} />)}</div>}
    <div className="mt-4 border-t pt-3">{s.lines.map((l, k) => { const look = lookOf(a, k); return <div key={k} className="flex min-h-10 items-center gap-3">
      <div className="flex-1">{s.lines.length > 1 ? <Switch on={!look.off} onChange={on => style(a, k, {off: !on})}>{l.name}</Switch> : l.name}</div>
      {twoColours(a, k) ? <span className="w-[72px] text-right text-[12.5px] text-dim">Green, red</span> : <LookButton name={l.name} look={look} onChange={to => style(a, k, to)} marks={!!l.as && l.as !== 'line' && l.as !== 'level'} />}</div>; })}</div>
    <div className="mt-4 flex items-center gap-1"><Button kind="quiet" className="-ml-2 hover:text-down" onClick={() => drop(a)}><Trash2 size={15} />Remove</Button>{changed && <Button kind="quiet" onClick={() => edit(a.id, {params: start, looks: undefined})}><RotateCcw size={14} />Reset</Button>}<span className="flex-1" /><Button kind="main" onClick={onDone}>Done</Button></div>
  </>;
}

// ───── On the chart ─────
const Icon = ({label, className, ...p}: ComponentProps<'button'> & {label: string; children: ReactNode}) => <button type="button" aria-label={label} title={label} {...p} className={cn('grid size-6 shrink-0 place-items-center rounded-full text-dim transition-colors hover:bg-hover hover:text-text', className)} />;
/** Name, values at one candle, and buttons that appear under the pointer */
export function StudyRow({item, layer, i, frame, technical}: {item: Item; layer: StudyLayer; i: number; frame: number; technical: boolean}) {
  const {a, study} = item, on = !a.hidden, name = titleOf(a), why = study.problem?.(a.params, frame), rest = 'hidden group-hover:grid group-focus-within:grid [@media(hover:none)]:hidden';
  // The alerts engine calculates these two, from the close
  const length = a.params.length as number, alert = technical && a.params.source === 'close' && ((a.kind === 'rsi' && length <= 100) || (a.kind === 'sma' && length >= 2 && length <= 200));
  return <div className="group pointer-events-auto flex min-h-6 w-fit max-w-full items-center gap-x-1 rounded-full bg-card/55 pr-1 pl-1.5 transition-colors hover:bg-raise">
    <button type="button" title="Settings" onClick={() => settings(a.id)} className={cn('flex min-w-0 flex-wrap items-center gap-x-2.5 text-left whitespace-pre transition-opacity', !on && 'opacity-45')}><span>{name}</span>
      {on && (why ? <span className="text-dim">{why}</span> : study.lines.map((_, k) => { const look = lookOf(a, k), v = look.off ? NaN : layer.value(item, k, i); return v === v && <span key={k} title={study.lines[k].name} className={cn('tabular-nums', study.lines.length > 4 && 'max-sm:hidden')} style={{color: twoColours(a, k) ? 'var(--text)' : `var(--${look.ink})`}}>{written(study, v)}</span>; }))}</button>
    <Icon label={`${on ? 'Hide' : 'Show'} ${name}`} aria-pressed={on} onClick={() => edit(a.id, {hidden: on})}>{on ? <Eye size={15} /> : <EyeOff size={15} />}</Icon>
    <Icon label={`${name} settings`} className={rest} onClick={() => settings(a.id)}><SlidersHorizontal size={14} /></Icon>
    {alert && <Icon label={`Set an alert on ${name}`} className={rest} onClick={() => openAlertBox({kind: a.kind as 'rsi' | 'sma', length, minutes: frame, ...(a.kind === 'rsi' && {level: a.params.high as number})})}><Bell size={14} /></Icon>}
    <Icon label={`Remove ${name}`} className={cn(rest, 'hover:text-down')} onClick={() => drop(a)}><X size={15} /></Icon></div>;
}
