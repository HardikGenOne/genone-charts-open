// The editor under the chart: write a strategy in Python, save it, and run it on this stock or on all of them
import {BookOpen, Check, ChevronDown, FileCode, LoaderCircle, Pencil, Play, Plus, RotateCcw, Save, Square, Trash2, X} from 'lucide-react';
import {Popover as P} from 'radix-ui';
import {type ReactNode, useEffect, useRef, useState} from 'react';
import {toast} from 'sonner';
import {useLocation} from 'wouter';
import {Examples, freeName, isChanged, isOwn, type Key, loadSaved, nameOf, nameProblem, openScript, remove, runEditor, save, stopCode, textOf, useEditor, useRan, useSaved, write} from '@/lib/code';
import {theList} from '@/lib/data';
import {plural} from '@/lib/format';
import {startCode} from '@/lib/runs';
import {site} from '@/lib/site';
import {showPf, showWin, statsOf} from '@/lib/stats';
import {set, useStore} from '@/lib/store';
import {Groups, Indicators} from '@/python/words';
import {Button, cn, Popover, Tip} from '@/ui';
import {CodeEditor, type EditorHandle} from './CodeEditor';
import {Resizer} from './Resizer';

const oops = (e: unknown) => toast.error((e as Error).message);
export function CodePanel() {
  const {codeHeight: height, codeHelp: help, python} = useStore(), {open, drafts} = useEditor(), {own, place, problem} = useSaved(), {busy, ran} = useRan(), [, go] = useLocation();
  const [naming, setNaming] = useState<'save' | 'rename' | null>(null), [fresh, setFresh] = useState(0), [done, setDone] = useState(''), editor = useRef<EditorHandle>(null), text = textOf(open, drafts, own), changed = isChanged(open, drafts, own), known = !isOwn(open) || drafts[open] !== undefined || own.some(s => s.name === nameOf(open));
  useEffect(() => { void loadSaved(); }, []);
  // The one that was open last has been deleted, for example in the folder
  useEffect(() => { if (place && !known) openScript('example:CPR break and retest'); }, [place, known]);
  useEffect(() => { setNaming(null); }, [open]);
  useEffect(() => { if (done) { const t = setTimeout(() => setDone(''), 2500); return () => clearTimeout(t); } }, [done]);
  const here = python && ran && ran.source === text ? ran : null;
  useEffect(() => { editor.current?.mark(here?.problem ?? null); }, [here, open, fresh, known]);

  const saveAs = async (name: string) => {
    try {
      const old = nameOf(open);
      if (naming === 'rename') { await save(name, own.find(s => s.name === old)!.code); if (changed) write(`own:${name}`, text); await remove(old); }
      else await save(name, text);
      write(open, null);
      openScript(`own:${name}`);
      setNaming(null);
      setDone(naming === 'rename' ? 'Renamed' : 'Saved');
    } catch (e) { oops(e); }
  };
  const onSave = () => { if (!isOwn(open)) setNaming('save'); else if (changed) save(nameOf(open), text).then(() => { if (textOf(open) === text) write(open, null); setDone('Saved'); }, oops); };
  const drop = (name: string) => {
    const code = own.find(s => s.name === name)!.code;
    remove(name).then(() => { write(`own:${name}`, null); if (open === `own:${name}`) openScript('example:CPR break and retest'); toast(`“${name}” deleted`, {duration: 10_000, action: {label: 'Undo', onClick: () => { save(freeName(name, useSaved.getState().own), code).catch(oops); }}}); }, oops);
  };
  const all = () => { runEditor(); const p = useStore.getState().python!; startCode(p); go('/backtest'); };

  return <section aria-label="Code" className="card relative flex shrink-0 flex-col max-lg:h-auto!" style={{height}}>
    <Resizer label="Editor height" height={height} onChange={h => set({codeHeight: h})} />
    <div className="flex flex-wrap items-center gap-1.5 border-b px-3 py-2">
      {naming ? <NameForm key={naming} start={naming === 'rename' ? nameOf(open) : freeName(nameOf(open) === 'Empty' ? 'My strategy' : nameOf(open), own)} button={naming === 'rename' ? 'Rename' : 'Save'} problem={n => nameProblem(n, own)} onDone={saveAs} onCancel={() => setNaming(null)} />
        : <><Picker open={open} onDelete={drop} />
          {changed && <Tip text="Kept in this browser, but not saved yet"><span className="px-1 text-[12.5px] text-signal">Not saved</span></Tip>}
          <span role="status" className={cn('text-[12.5px] text-up', done && !changed && 'px-1')}>{!changed && done}</span>
          <Tip text={isOwn(open) ? 'Save (⌘S)' : 'Save as your own (⌘S)'}><Button kind="quiet" onClick={onSave} disabled={isOwn(open) && !changed}><Save size={15} />Save</Button></Tip>
          {isOwn(open) && changed && <Tip text="Keep the saved one as it is, and save this as another"><Button kind="quiet" onClick={() => setNaming('save')}><Plus size={15} />Save as new</Button></Tip>}
          {isOwn(open) && known && <Tip text="Rename"><Button kind="quiet" className="w-8 px-0" aria-label="Rename" onClick={() => setNaming('rename')} disabled={!own.some(s => s.name === nameOf(open))}><Pencil size={14} /></Button></Tip>}
          {changed && <Tip text={isOwn(open) ? 'Back to the saved code' : 'Back to the original'}><Button kind="quiet" className="w-8 px-0" aria-label="Undo all changes" onClick={() => { const old = text; write(open, null); setFresh(n => n + 1); toast('Changes taken back', {duration: 10_000, action: {label: 'Undo', onClick: () => { write(open, old); setFresh(n => n + 1); }}}); }}><RotateCcw size={14} /></Button></Tip>}</>}
      <span className="flex-1" />
      <Button kind="quiet" onClick={all}>Run on all {theList().stocks.length} stocks</Button>
      {busy ? <Button kind="soft" className="h-9 px-4" onClick={stopCode}><Square size={13} />Stop</Button> : <Tip text="Run on this stock (⌘ + Enter)"><Button kind="main" className="h-9 px-4" onClick={runEditor}><Play size={15} />Run</Button></Tip>}
      <Tip text={help ? 'Hide the commands' : 'Show the commands'}><Button kind="quiet" on={help} className="w-8 px-0" aria-label="Commands" onClick={() => set({codeHelp: !help})}><BookOpen size={16} /></Button></Tip>
      <Tip text="Close the editor"><Button kind="quiet" className="w-8 px-0" aria-label="Close the editor" onClick={() => set({code: false})}><X size={16} /></Button></Tip>
    </div>
    {problem && <p role="alert" className="flex items-center gap-2 border-b px-4 py-2 text-signal">{problem}. <Button kind="soft" className="h-7 text-text" onClick={() => void loadSaved()}>Try again</Button></p>}
    <div className="flex min-h-0 flex-1 max-lg:flex-col">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 overflow-hidden">{known ? <CodeEditor key={`${open} ${fresh}`} ref={editor} text={text} onChange={t => write(open, t)} onRun={runEditor} onSave={onSave} /> : <p className="p-4 text-dim">Opening {nameOf(open)}…</p>}</div>
        <Outcome text={text} onLine={n => editor.current?.goTo(n)} />
      </div>
      {help && <Commands />}
    </div>
  </section>;
}

function Picker({open, onDelete}: {open: Key; onDelete: (name: string) => void}) {
  const {drafts} = useEditor(), {own, place} = useSaved();
  const row = (k: Key, more?: ReactNode) => <div key={k} className="group flex items-center rounded-xl hover:bg-hover"><P.Close onClick={() => openScript(k)} className="flex h-9 min-w-0 flex-1 items-center gap-2 px-2.5 text-left"><span className="size-4 shrink-0 text-accent">{k === open && <Check size={16} />}</span><span className="truncate">{nameOf(k)}</span>{isChanged(k, drafts, own) && <span className="shrink-0 text-[12px] text-signal">Not saved</span>}</P.Close>{more}</div>;
  const title = 'px-2.5 pt-2 pb-1 text-[12.5px] text-dim';
  return <Popover className="max-h-[60vh] w-80 overflow-y-auto" trigger={<Button kind="soft" className="h-9 max-w-72 pl-3"><FileCode size={16} className="shrink-0 text-accent" /><span className="truncate font-semibold">{nameOf(open)}</span>{!isOwn(open) && <span className="text-[12px] text-dim">example</span>}<ChevronDown size={15} className="shrink-0 text-dim" /></Button>}>
    <p className={title}>Your strategies</p>
    {own.length ? own.map(s => row(`own:${s.name}`, <button type="button" aria-label={`Delete ${s.name}`} title="Delete" onClick={() => onDelete(s.name)} className="mr-1 grid size-7 shrink-0 place-items-center rounded-full text-dim hover:bg-raise hover:text-down"><Trash2 size={14} /></button>)) : <p className="px-2.5 pb-2 leading-relaxed">None saved yet. Open an example, change it, and press Save.</p>}
    <p className={cn(title, 'mt-1 border-t')}>Start from</p>
    {Examples.map(s => row(`example:${s.name}`, s.name === 'Empty' ? <Plus size={15} className="mr-3 text-dim" /> : undefined))}
    {place && <p className="mt-1 border-t px-2.5 py-2 text-[12.5px] leading-relaxed text-dim">{place === 'mac' ? 'Saved on this Mac, in the website’s folder under data/strategies, one .py file each. What you save over or delete is kept in its folder “Older versions”.' : place === 'online' ? 'Saved in your Neon database. Every device you log in on has them.' : site.guest ? 'Saved in this browser only.' : 'Saved in this browser only. Clearing its data removes them.'}</p>}
  </Popover>;
}
function NameForm({start, button, problem, onDone, onCancel}: {start: string; button: string; problem: (name: string) => string; onDone: (name: string) => void; onCancel: () => void}) {
  const [name, setName] = useState(start), clean = name.trim(), why = clean ? problem(clean) : '';
  return <form className="flex flex-wrap items-center gap-1.5" onSubmit={e => { e.preventDefault(); if (clean && !why) onDone(clean); }} onKeyDown={e => { if (e.key === 'Escape') onCancel(); }}>
    <input autoFocus aria-label="Name of the strategy" value={name} onFocus={e => e.target.select()} onChange={e => setName(e.target.value)} maxLength={60} className={cn('h-9 w-64 rounded-xl border bg-raise px-3 outline-none focus:border-accent', why && clean !== start && 'border-down')} />
    <Button type="submit" kind="main" className="h-9 px-4" disabled={!clean || !!why}>{button}</Button><Button kind="quiet" onClick={onCancel}>Cancel</Button>{why && clean !== start && <span role="alert" className="text-[12.5px] text-down">{why}</span>}</form>;
}

/** What the last run gave, or what went wrong and where */
function Outcome({text, onLine}: {text: string; onLine: (line: number) => void}) {
  const {busy, ran} = useRan(), python = useStore(s => s.python), last = useStore(s => s.last), shown = python && ran?.symbol === last ? ran : null, other = shown && shown.source !== text, line = shown?.problem?.line;
  const all = shown?.result ? statsOf(shown.result.trades) : null;
  return <div className="max-h-[45%] shrink-0 overflow-y-auto border-t px-4 py-2.5" role="status">
    {busy ? <p className="flex items-center gap-2 text-dim"><LoaderCircle size={15} className="animate-spin" />Running on {last}…</p>
      : !shown ? <p className="text-dim">Press Run to see the trades of this code on the chart.</p>
      : shown.failed ? <p className="text-down">Python could not run: {shown.failed}</p>
      : shown.problem ? <p className="text-down">{line ? <button type="button" className="mr-1.5 font-semibold underline underline-offset-2" onClick={() => onLine(line)}>Line {line}</button> : null}{shown.problem.text}</p>
      : all && <p><b className="font-semibold">{shown.symbol}</b> {plural(all.trades, 'trade')}, {showWin(all)} wins, profit factor {showPf(all)} before costs <span className="text-dim">in {(shown.ms / 1000).toFixed(1)} s</span></p>}
    {other && python && !busy && <p className="mt-0.5 text-[12.5px] text-signal">The chart shows {python.name === nameOf(useEditor.getState().open) ? 'the code as it was at the last run' : `“${python.name}”`}. Press Run to use this one.</p>}
    {shown?.printed && !busy && <pre aria-label="Printed by the code" className="mt-2 max-h-40 overflow-auto rounded-xl bg-raise p-3 font-mono text-[12.5px] leading-relaxed whitespace-pre-wrap">{shown.printed}</pre>}
  </div>;
}

function Commands() {
  const code = 'font-mono text-[12.5px] whitespace-pre-wrap text-text';
  return <aside aria-label="Commands" className="w-[330px] shrink-0 space-y-4 overflow-y-auto border-l px-4 py-3 max-lg:max-h-80 max-lg:w-full max-lg:border-t max-lg:border-l-0">
    <p className="leading-relaxed text-dim">Your code decides when to trade. The site fills the orders, closes the trades and counts the results. It is asked at each candle’s close and can’t see later candles.</p>
    {Groups.map(g => <div key={g.title}><h3 className="mb-1.5 font-semibold">{g.title}</h3><dl className="space-y-1.5">{g.words.map(([name, what]) => <div key={name}><dt className={code}>{name}</dt><dd className="text-[12.5px] text-dim">{what}</dd></div>)}</dl></div>)}
    <div><h3 className="mb-1.5 font-semibold">Indicators</h3><p className="mb-2 text-[12.5px] leading-relaxed text-dim">The same {Indicators.length} as on the chart, on 5-minute candles. ema(9) is the value now, ema(9, ago=1) one candle earlier. Those with several lines are read like bollinger(20).upper.</p>
      <dl className="space-y-1.5">{Indicators.map(i => <div key={i.id}><dt className={code}>{i.call}</dt><dd className="text-[12.5px] text-dim">{i.name}{i.lines.length ? `: ${i.lines.map(l => '.' + l).join(' ')}` : ''}</dd></div>)}</dl></div>
  </aside>;
}
