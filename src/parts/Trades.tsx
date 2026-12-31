import {useVirtualizer} from '@tanstack/react-virtual';
import {useEffect, useMemo, useRef} from 'react';
import type {Trade} from '@/engine/rules.js';
import {clock, dayName, f1, f2, pct, price, tone} from '@/lib/format';
import {type Sortable, sorted} from '@/lib/sort';
import {resultOf, showPf, showWin, statsOf} from '@/lib/stats';
import {set, useStore} from '@/lib/store';
import {cn} from '@/ui';
import {SortBar} from './SortBar';

const Stat = ({name, value, className}: {name: string; value: string; className?: string}) => <div><dt className="text-[12.5px] text-dim">{name}</dt><dd className={cn('text-[18px] font-semibold tracking-tight', className)}>{value}</dd></div>;
export function Stats({trades, cost}: {trades: Trade[]; cost: number}) {
  const all = statsOf(trades, cost), long = statsOf(trades.filter(t => t.dir > 0), cost), short = statsOf(trades.filter(t => t.dir < 0), cost);
  return <dl className="grid grid-cols-3 gap-x-3 gap-y-3 border-b px-4 pt-1 pb-4">
    <Stat name="Trades" value={String(all.trades)} /><Stat name="Win rate" value={showWin(all)} /><Stat name="Profit factor" value={showPf(all)} />
    <Stat name="Average trade" value={all.trades ? pct(all.avg) : '–'} className={tone(all.avg)} /><Stat name="Long win, PF" value={long.trades ? `${showWin(long)}, ${showPf(long)}` : '–'} className="pt-0.5 text-[14px]" /><Stat name="Short win, PF" value={short.trades ? `${showWin(short)}, ${showPf(short)}` : '–'} className="pt-0.5 text-[14px]" />
  </dl>;
}

const Sorts: Sortable<Trade>[] = [{name: 'Date', value: t => t.entry_time}, {name: 'Result', value: t => resultOf(t)}, {name: 'Long or short', value: t => t.side}, {name: 'Exit', value: t => t.reason}, {name: 'Entry time', value: t => t.entry_time % 86_400}, {name: 'Time in the trade', value: t => t.exit_time - t.entry_time}, {name: 'CPR width', value: t => t.width_pct}];
const Options = Sorts.map(({name}) => ({name, up: ['Long or short', 'Exit', 'Entry time'].includes(name)}));
export function TradeList({trades, cost, selected, onPick, empty}: {trades: Trade[]; cost: number; selected: number; onPick: (i: number) => void; empty: string}) {
  const sort = useStore(s => s.sorts.trades), order = useMemo(() => sorted(trades.map((_, i) => i), Sorts.map(c => ({name: c.name, value: (i: number) => c.value(trades[i])})), sort.by, sort.together), [trades, sort]);
  const box = useRef<HTMLDivElement>(null), rows = useVirtualizer({count: trades.length, getScrollElement: () => box.current, estimateSize: () => 64, overscan: 8});
  useEffect(() => { const at = order.indexOf(selected); if (at >= 0) rows.scrollToIndex(at, {align: 'auto'}); }, [selected, trades]);
  const before = useRef(sort);
  useEffect(() => { if (before.current !== sort) box.current?.scrollTo({top: 0}); before.current = sort; }, [sort]);
  if (!trades.length) return <p className="p-4 leading-relaxed text-dim">{empty}</p>;
  return <><SortBar className="border-b px-3 py-2" value={sort} onChange={trade => set(s => ({sorts: {...s.sorts, trades: trade}}))} options={Options} unique="Date" plain="oldest first" /><div ref={box} className="min-h-0 flex-1 overflow-y-auto max-lg:h-96 max-lg:flex-none"><div className="relative" style={{height: rows.getTotalSize()}}>
    {rows.getVirtualItems().map(({index, start}) => { const i = order[index], t = trades[i], r = resultOf(t, cost); return <button key={i} type="button" onClick={() => onPick(i)} aria-current={i === selected || undefined} style={{transform: `translateY(${start}px)`}}
      className={cn('absolute inset-x-0 top-0 grid h-16 grid-cols-[1fr_auto] content-center gap-x-3 border-b px-4 text-left  transition-colors hover:bg-raise focus-visible:outline-offset-[-2px]', i === selected && 'bg-hover hover:bg-hover')}>
      <span><span className="text-dim">#{i + 1}</span> {dayName(t.entry_time)} <b className="font-semibold">{t.side}</b></span><span className={cn('text-right font-semibold', tone(r))}>{pct(r)}</span>
      <span className="truncate text-[12.5px] text-dim">{clock(t.entry_time)} at {price(t.entry)}, {t.part ? 'rest' : 'out'} {clock(t.exit_time)} at {price(t.exit)}</span><span className="text-right text-[12.5px] text-dim">{t.reason}</span>
      <span className="col-span-2 truncate text-[12.5px] text-dim">{t.stop === null ? 'No stop' : `${t.onClose ? 'Stop on a close beyond' : 'Stop'} ${price(t.stop)}`}, {t.part ? `${t.part[0]}% out ${clock(t.part[1])} at ${price(t.part[2])}` : t.target === null ? 'no target' : `target ${price(t.target)}`}, CPR {f2(t.width_pct)}%</span></button>; })}
  </div></div></>;
}
