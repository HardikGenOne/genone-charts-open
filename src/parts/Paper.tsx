import {Clock, NotebookPen} from 'lucide-react';
import {Link} from 'wouter';
import {clockSeconds, pct, price, tone} from '@/lib/format';
import {act, type Now, type Trade, tradeOf, usePaper, useProfits} from '@/lib/paper';
import {cn} from '@/ui';

export const money = (x: number) => `${x < 0 ? '−' : x > 0 ? '+' : ''}₹${price(Math.abs(x))}`;
export const at = (iso: string) => clockSeconds(Date.parse(iso) / 1000 + 19_800);
export const Side = ({trade}: {trade: Trade}) => <span className={cn('rounded-full px-2 py-0.5 text-[12px] font-semibold', trade.side === 'buy' ? 'bg-up/15 text-up' : 'bg-down/15 text-down')}>{act(trade)}</span>;
export const Ended = {stop: 'Stop hit', target: 'Target hit', time: 'Closed at 15:10'} as const;
export const stateOf = (t: Trade) => (t.status === 'waiting' ? 'Waiting for the first price' : t.status === 'skipped' ? 'Skipped, no price came' : t.status === 'open' ? 'Open' : Ended[t.reason!]);
/** Profit after costs, with the part before costs under it. An old price is marked with a small clock */
export function Profit({now, className}: {now: Now | null; className?: string}) {
  if (!now) return <span className={cn('text-dim', className)}>–</span>;
  return <span className={cn('leading-tight tabular-nums', now.old && 'opacity-60', className)} title={`Before costs ${money(now.before)}, costs ₹${price(now.costs)}${now.old ? '. The price is not updating' : ''}`}>
    <span className={cn('block font-semibold', tone(now.after))}>{now.old && <Clock size={12} aria-label="Old price" className="mr-1 inline-block align-[-1px] text-signal" />}{money(now.after)}</span>
    <span className={cn('block text-[12.5px]', tone(now.after))}>{pct(now.percent)}</span></span>;
}
/** Today's paper trade in the stock of the chart */
export function PaperStrip({symbol}: {symbol: string}) {
  const trade = usePaper(s => tradeOf(s.view, symbol)), [now] = useProfits(trade ? [trade] : []);
  if (!trade) return null;
  const part = (name: string, value: string) => <span className="whitespace-nowrap"><span className="text-dim">{name}</span> <span className="font-medium tabular-nums">{value}</span></span>;
  return <section aria-label="Paper trade" className="card flex shrink-0 flex-wrap items-center gap-x-5 gap-y-1 rounded-[16px] px-4 py-2">
    <Link href="/paper" className="flex items-center gap-2 font-semibold hover:underline"><NotebookPen size={15} className="text-accent" />Paper trade</Link><Side trade={trade} />
    {trade.entry !== null && <>{part('Shares', String(trade.quantity))}{part('Entry', `${price(trade.entry)} at ${at(trade.entry_at!)}`)}</>}
    {trade.stop !== null && part('Stop', price(trade.stop))}{trade.target !== null && part('Target', price(trade.target))}
    {trade.exit !== null && part('Exit', `${price(trade.exit)} at ${at(trade.exit_at!)}`)}
    <span className="text-dim">{stateOf(trade)}</span><span className="flex-1" />
    {now && <span className="flex items-baseline gap-4">{part('Before costs', money(now.before))}<span className="whitespace-nowrap"><span className="text-dim">P&amp;L</span> <span className={cn('text-[16px] font-semibold tabular-nums', tone(now.after), now.old && 'opacity-60')}>{money(now.after)} ({pct(now.percent)})</span></span></span>}
  </section>;
}
