// Everything around drawing on the chart: the tools beside it, and the bar for the drawing that is chosen
import {Bell, BellRing, BringToFront, Copy, Eye, EyeOff, Lock, LockOpen, Magnet, MousePointer2, MoveUpRight, PaintbrushVertical, Pencil, Redo2, Ruler, Square, Trash2, TrendingDown, TrendingUp, Type, Undo2, X} from 'lucide-react';
import {ContextMenu as M, DropdownMenu as D, Popover as P} from 'radix-ui';
import {type ReactNode, useEffect, useRef} from 'react';
import {toast} from 'sonner';
import {change, Clicks, type Drawing, drawingsOf, edit, InkNames, Inks, Keys, type Look, redo, remove, take, type Tool, Tools, undo, useDraw} from '@/lib/drawings';
import {stateOf, useAlerts} from '@/lib/alerts';
import {plural} from '@/lib/format';
import {lineAlerts, partsOf} from '@/lib/lines';
import {Button, cn, Tip} from '@/ui';

/** Small pictures for the tools the icon set has none for */
const Draw = ({children}: {children: ReactNode}) => <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{children}</svg>;
const dot = (x: number, y: number) => <circle cx={x} cy={y} r="2.2" fill="var(--card)" />;
const Icons: Record<Tool, ReactNode> = {
  trend: <Draw><path d="M5 19 19 5" />{dot(5, 19)}{dot(19, 5)}</Draw>, arrow: <MoveUpRight size={18} />, ray: <Draw><path d="M5 19 21 3" />{dot(5, 19)}{dot(13, 11)}</Draw>, extended: <Draw><path d="M2 22 22 2" />{dot(8, 16)}{dot(16, 8)}</Draw>,
  hline: <Draw><path d="M2 12h20" />{dot(12, 12)}</Draw>, hray: <Draw><path d="M5 12h17" />{dot(5, 12)}</Draw>, vline: <Draw><path d="M12 2v20" />{dot(12, 12)}</Draw>, channel: <Draw><path d="M3 15 17 4M7 20 21 9" />{dot(3, 15)}{dot(17, 4)}</Draw>,
  fib: <Draw><path d="M3 4h18M3 9.500h18M3 14.500h18M3 20h18" /></Draw>, rect: <Square size={17} />, brush: <PaintbrushVertical size={18} />, long: <TrendingUp size={18} />, short: <TrendingDown size={18} />, text: <Type size={18} />, measure: <Ruler size={18} />,
};
const Groups: [name: string, tools: Tool[]][] = [['Lines', ['trend', 'arrow', 'ray', 'extended', 'hline', 'hray', 'vline', 'channel']], ['Fibonacci', ['fib']], ['Shapes', ['rect', 'brush']], ['Positions', ['long', 'short']], ['Text', ['text']], ['Measure', ['measure']]];
const square = 'grid size-9 shrink-0 place-items-center rounded-xl text-dim transition-colors hover:bg-hover hover:text-text disabled:pointer-events-none disabled:opacity-35 aria-pressed:bg-hover aria-pressed:text-accent';
const Tile = ({name, on, onClick, disabled, children}: {name: string; on?: boolean; onClick: () => void; disabled?: boolean; children: ReactNode}) => <Tip text={name}><button type="button" aria-label={name} aria-pressed={on} disabled={disabled} onClick={onClick} className={square}>{children}</button></Tip>;
const keyOf = (t: Tool) => (Keys[t] ? `Alt + ${Keys[t]}` : t === 'measure' ? 'Shift + click' : '');
const named = (t: Tool) => Tools[t] + (keyOf(t) ? `, ${keyOf(t)}` : '');
const Gap = () => <span aria-hidden className="m-1 shrink-0 bg-line max-lg:h-5 max-lg:w-px lg:h-px lg:w-5" />;

/** The tools, in a column left of the chart, or in a row under it on a small screen */
export function DrawRail({symbol}: {symbol: string}) {
  const {tool, recent, magnet, stay, locked, hidden} = useDraw(), n = useDraw(s => drawingsOf(symbol, s).length), back = useDraw(s => !!s.past[symbol]?.length), again = useDraw(s => !!s.future[symbol]?.length);
  const clear = () => { change(symbol, () => [], {selected: null}); toast(`${plural(n, 'drawing')} on ${symbol} removed`, {action: {label: 'Undo', onClick: () => undo(symbol)}}); };
  return <div role="toolbar" aria-label="Drawing tools" aria-orientation="vertical" className="flex shrink-0 items-center gap-0.5 overflow-auto p-1.5 [scrollbar-width:none] max-lg:border-t lg:flex-col lg:border-r">
    <Tile name="Move and choose, Esc" on={!tool} onClick={() => take(null)}><MousePointer2 size={18} /></Tile>
    {Groups.map(([name, tools]) => {
      const shown = tools.includes(tool!) ? tool! : recent.find(t => tools.includes(t)) ?? tools[0], pick = (t: Tool) => take(tool === t ? null : t);
      if (tools.length === 1) return <Tile key={name} name={named(shown)} on={tool === shown} onClick={() => pick(shown)}>{Icons[shown]}</Tile>;
      return <div key={name} className="group relative shrink-0"><Tile name={named(shown)} on={tool === shown} onClick={() => pick(shown)}>{Icons[shown]}</Tile>
        <D.Root modal={false}><D.Trigger aria-label={`More: ${name}`} title={`More: ${name}`} className="absolute right-0 bottom-0 grid size-4 place-items-center rounded-md text-dim hover:bg-raise hover:text-text data-[state=open]:text-accent"><svg width="6" height="6" aria-hidden><path d="M6 0v6H0z" fill="currentColor" /></svg></D.Trigger>
          <D.Portal><D.Content side={innerWidth >= 1024 ? 'right' : 'top'} align="start" sideOffset={10} collisionPadding={8} onCloseAutoFocus={e => e.preventDefault()} className="z-50 min-w-60 rounded-2xl border bg-card p-1.5 shadow-lift">
            {tools.map(t => <D.Item key={t} onSelect={() => take(t)} className={cn('flex h-9 cursor-pointer items-center gap-2.5 rounded-xl px-2.5 outline-none data-highlighted:bg-hover', tool === t && 'text-accent')}>{Icons[t]}<span className="flex-1">{Tools[t]}</span><span className="text-[12px] text-dim max-sm:hidden">{keyOf(t)}</span></D.Item>)}
          </D.Content></D.Portal></D.Root></div>;
    })}
    <Gap />
    <Tile name="Magnet: stick to the open, high, low and close" on={magnet} onClick={() => useDraw.setState({magnet: !magnet})}><Magnet size={17} /></Tile>
    <Tile name="Keep the tool after drawing" on={stay} onClick={() => useDraw.setState({stay: !stay})}><Pencil size={17} /></Tile>
    <Tile name={locked ? 'Drawings are locked. Unlock them' : 'Lock all drawings'} on={locked} onClick={() => useDraw.setState({locked: !locked})}>{locked ? <Lock size={17} /> : <LockOpen size={17} />}</Tile>
    <Tile name={hidden ? 'Show the drawings' : 'Hide all drawings'} on={hidden} onClick={() => useDraw.setState({hidden: !hidden, selected: null, tool: null})}>{hidden ? <EyeOff size={17} /> : <Eye size={17} />}</Tile>
    <Gap />
    <Tile name="Undo, ⌘Z" disabled={!back} onClick={() => undo(symbol)}><Undo2 size={17} /></Tile>
    <Tile name="Redo, ⇧⌘Z" disabled={!again} onClick={() => redo(symbol)}><Redo2 size={17} /></Tile>
    <Tile name={`Remove all drawings on ${symbol}`} disabled={!n} onClick={clear}><Trash2 size={17} /></Tile>
  </div>;
}

const steps = (tool: Tool, step: number) => (tool === 'brush' ? 'Press and draw' : Clicks[tool] === 1 ? 'Click where it goes' : step === 0 ? 'Click the start' : step === 1 ? 'Click the end' : 'Click the width');
const Dash = ({dash}: {dash: Look['dash']}) => <svg width="22" height="10" aria-hidden><path d="M2 5h18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeDasharray={['', '5 4', '.1 4'][dash]} /></svg>;
/** Under the chart: what to do next with a tool, or colours and more for the chosen drawing */
export function DrawBar({symbol, onCopy, onAlert}: {symbol: string; onCopy: (d: Drawing) => void; onAlert?: (d: Drawing) => void}) {
  const tool = useDraw(s => s.tool), step = useDraw(s => s.step), d = useDraw(s => drawingsOf(symbol, s).find(x => x.id === s.selected)), all = useDraw(s => s.locked), hidden = useDraw(s => s.hidden), alerted = useAlerts(s => !!d && lineAlerts(s.view?.alerts, symbol).some(a => a.shape!.id === d.id && stateOf(a) === 'active'));
  const bar = 'absolute bottom-9 left-1/2 z-20 flex max-w-[calc(100%-16px)] -translate-x-1/2 items-center gap-0.5 rounded-full border bg-card p-1 shadow-lift';
  if (tool) return <div role="status" className={cn(bar, 'pointer-events-none pl-3.5 text-[13px]')}><span className="truncate"><b className="font-semibold">{Tools[tool]}</b> <span className="text-dim">{steps(tool, step)}</span></span><button type="button" aria-label="Stop drawing" title="Stop drawing, Esc" onClick={() => take(null)} className="pointer-events-auto ml-1 grid size-7 shrink-0 place-items-center rounded-full text-dim hover:bg-hover hover:text-text"><X size={15} /></button></div>;
  if (!d || hidden) return null;
  const style = (to: Partial<Look>) => { edit(symbol, d.id, to); useDraw.setState(s => ({looks: {...s.looks, [d.tool]: {ink: d.ink, width: d.width, dash: d.dash, ...to}}})); }, plain = d.tool === 'long' || d.tool === 'short', small = 'size-8 px-0';
  const ink = (i: Look['ink']) => <span className="block size-4 rounded-full ring-1 ring-line" style={{background: `var(--${i})`}} />;
  return <div role="toolbar" aria-label={Tools[d.tool]} className={bar}>
    {d.tool === 'text' && <Words key={d.id} symbol={symbol} d={d} />}
    {!plain && <P.Root><P.Trigger asChild><Button kind="quiet" className={small} aria-label="Colour and line" title="Colour and line">{ink(d.ink)}</Button></P.Trigger>
      <P.Portal><P.Content side="top" sideOffset={8} collisionPadding={8} className="z-40 rounded-2xl border bg-card p-2 shadow-lift">
        <div className="grid grid-cols-4 gap-1">{Inks.map(i => <Button key={i} kind="quiet" on={d.ink === i} className={small} aria-label={InkNames[i]} title={InkNames[i]} onClick={() => style({ink: i})}>{ink(i)}</Button>)}</div>
        <div className="mt-1.5 flex gap-1 border-t pt-1.5">{[1, 2, 3, 4].map(w => <Button key={w} kind="quiet" on={d.width === w} className={small} aria-label={d.tool === 'text' ? `Size ${w}` : `Width ${w}`} onClick={() => style({width: w})}>{d.tool === 'text' ? <span style={{fontSize: 10 + w * 2}}>A</span> : <span className="block w-4 rounded-full bg-current" style={{height: w}} />}</Button>)}</div>
        {d.tool !== 'text' && d.tool !== 'brush' && <div className="mt-1.5 flex gap-1 border-t pt-1.5">{([0, 1, 2] as const).map(x => <Button key={x} kind="quiet" on={d.dash === x} className="flex-1 px-1" aria-label={['Solid', 'Dashed', 'Dotted'][x]} title={['Solid', 'Dashed', 'Dotted'][x]} onClick={() => style({dash: x})}><Dash dash={x} /></Button>)}</div>}
      </P.Content></P.Portal></P.Root>}
    {onAlert && partsOf(d).length > 0 && <Tip text={alerted ? 'It has an alert. Set or change one' : 'Set an alert on it'}><Button kind="quiet" className={cn(small, alerted && 'text-signal')} aria-label="Set an alert on it" onClick={() => onAlert(d)}>{alerted ? <BellRing size={16} /> : <Bell size={16} />}</Button></Tip>}
    <Tip text="Copy, ⌘C and ⌘V"><Button kind="quiet" className={small} aria-label="Make a copy" onClick={() => onCopy(d)}><Copy size={16} /></Button></Tip>
    <Tip text={d.locked ? 'Unlock' : 'Lock in place'}><Button kind="quiet" on={!!d.locked} className={small} aria-label="Lock in place" onClick={() => edit(symbol, d.id, {locked: !d.locked})}>{d.locked ? <Lock size={16} /> : <LockOpen size={16} />}</Button></Tip>
    <Tip text="Remove, Delete"><Button kind="quiet" className={cn(small, 'hover:text-down')} aria-label="Remove" disabled={d.locked || all} onClick={() => remove(symbol, d.id)}><Trash2 size={16} /></Button></Tip>
  </div>;
}
function Words({symbol, d}: {symbol: string; d: Drawing}) {
  const box = useRef<HTMLInputElement>(null), typed = useRef(false);
  useEffect(() => { if (d.text === 'Text') { box.current?.focus(); box.current?.select(); } }, []);
  return <input ref={box} aria-label="Text on the chart" value={d.text ?? ''} maxLength={120} placeholder="Write something" disabled={d.locked}
    onChange={e => { edit(symbol, d.id, {text: e.target.value}, !typed.current); typed.current = true; }} onKeyDown={e => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); e.currentTarget.blur(); } }}
    onBlur={() => { typed.current = false; if (!drawingsOf(symbol).find(x => x.id === d.id)?.text?.trim()) remove(symbol, d.id); }}
    className="h-8 w-44 min-w-0 rounded-full bg-raise px-3 text-[13px] outline-none focus:ring-1 focus:ring-accent" />;
}
/** The first lines of the right-click menu, when it was opened on a drawing */
export function DrawMenu({symbol, id, item, onCopy, onAlert}: {symbol: string; id: string; item: string; onCopy: () => void; onAlert?: (d: Drawing) => void}) {
  const d = useDraw(s => drawingsOf(symbol, s).find(x => x.id === id)), all = useDraw(s => s.locked);
  if (!d) return null;
  return <>{onAlert && partsOf(d).length > 0 && <M.Item className={cn(item, 'font-medium')} onSelect={() => onAlert(d)}><Bell size={15} className="text-accent" />Alert on the {Tools[d.tool].toLowerCase()}</M.Item>}<M.Item className={item} onSelect={onCopy}><Copy size={15} className="text-dim" />Copy the {Tools[d.tool].toLowerCase()}</M.Item>
    <M.Item className={item} onSelect={() => change(symbol, l => [...l.filter(x => x.id !== id), d])}><BringToFront size={15} className="text-dim" />Bring to the front</M.Item>
    <M.Item className={item} onSelect={() => edit(symbol, id, {locked: !d.locked})}>{d.locked ? <LockOpen size={15} className="text-dim" /> : <Lock size={15} className="text-dim" />}{d.locked ? 'Unlock' : 'Lock in place'}</M.Item>
    {!d.locked && !all && <M.Item className={item} onSelect={() => remove(symbol, id)}><Trash2 size={15} className="text-down" />Remove</M.Item>}
    <M.Separator className="mx-2.5 my-1.5 h-px bg-line" /></>;
}
