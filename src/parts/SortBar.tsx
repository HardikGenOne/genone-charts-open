// "Sort by" with one or more things, each with its own direction
import {ArrowDown, ArrowUp, Plus, X} from 'lucide-react';
import {Popover as P} from 'radix-ui';
import type {By} from '@/lib/sort';
import {Button, Choice, cn, Popover} from '@/ui';

export interface Sorting { by: By[]; together: boolean }
export interface Option { name: string; /** Starts with the lowest or the first letter */ up?: boolean }
export function SortBar({value: {by, together}, onChange, options, unique, plain, className}: {value: Sorting; onChange: (s: Sorting) => void; options: Option[]; /** No two are equal in this, so nothing can follow it: a new one takes its place */ unique?: string; /** The order without any sorting */ plain: string; className?: string}) {
  const free = options.filter(o => !by.some(b => b.name === o.name)), put = (next: By[]) => onChange({by: next, together});
  return <div role="group" aria-label="Sort by" className={cn('flex flex-wrap items-center gap-1.5', className)}>
    <span className="px-1 text-[13px] text-dim">Sort by</span>
    {!by.length && <span className="flex h-8 items-center px-1 text-[13px]">Nothing, so {plain}</span>}
    {by.map((b, i) => <span key={b.name} className="flex h-8 items-center rounded-full border bg-raise text-[13px]">
      <button type="button" onClick={() => put(by.map(x => (x === b ? {...b, down: !b.down} : x)))} aria-label={`${b.name}, ${b.down ? 'highest' : 'lowest'} first. Turn round`} title={b.down ? 'Highest first' : 'Lowest first'} className={"flex h-full items-center gap-1.5 rounded-full pr-1 pl-3 hover:text-accent"}>
        {by.length > 1 && !together && <span className="text-dim">{i + 1}</span>}{b.name}{b.down ? <ArrowDown size={13} /> : <ArrowUp size={13} />}</button>
      <button type="button" onClick={() => put(by.filter(x => x !== b))} aria-label={`Don’t sort by ${b.name}`} className="grid h-full w-7 place-items-center rounded-full text-dim hover:text-text"><X size={13} /></button></span>)}
    {free.length > 0 && <Popover className="min-w-44" trigger={<Button kind="quiet" className="px-2.5 text-[13px]"><Plus size={14} />Add</Button>}>
      {free.map(o => <P.Close key={o.name} asChild><button type="button" onClick={() => put([...by.filter(b => together || b.name !== unique), {name: o.name, down: !o.up}])} className="flex h-8 w-full items-center rounded-xl px-2.5 text-left outline-none hover:bg-hover focus-visible:bg-hover">{o.name}</button></P.Close>)}</Popover>}
    {by.length > 1 && <Choice small label="How they count" value={together ? 'all' : 'order'} onChange={v => onChange({by, together: v === 'all'})} options={[['all', 'Best in all'], ['order', 'In this order']]} />}
    {by.length > 0 && <Button kind="quiet" className="px-2.5 text-[13px]" onClick={() => put([])}><X size={14} />Clear sorting</Button>}
  </div>;
}
