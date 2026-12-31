import {Clock} from 'lucide-react';
import type {Fresh} from '@/lib/fresh';
import {clockSeconds, dayName, pct, price, tone} from '@/lib/format';
import {type Quote, useFeed} from '@/lib/quotes';
import {cn} from '@/ui';

/** When the last trade was, on Indian time with seconds */
export const tradedAt = (q: Quote) => clockSeconds(Date.parse(q.traded) / 1000 + 19_800);
/** Glows while prices are live, and turns amber and still when they stop */
export const LiveDot = ({on, className}: {on: boolean; className?: string}) => <span aria-hidden className={cn('inline-block size-2.5 shrink-0 rounded-full', on ? 'live-dot bg-up' : 'bg-signal', className)} />;
/** Whether a price should be moving, but is not */
export const useOld = (quote?: Quote) => useFeed(f => f.status) !== 'closed' && !!quote?.stale;
/** A price and its change on the day. An old price is dimmed, with a small clock. */
export function PriceTag({of: {quote, close, change, to}, className, size = 'text-[15px]'}: {of: Fresh; className?: string; size?: string}) {
  const old = useOld(quote);
  return <span className={cn('leading-tight', className)} title={quote ? `${old ? 'Not updating. The last trade seen was' : 'Last trade'} at ${tradedAt(quote)} on ${dayName(to)}` : `At the close on ${dayName(to)}`}>
    <span className={cn('block font-semibold tabular-nums', size, old && 'text-dim')}>{old && <Clock size={12} aria-label="Old price" className="mr-1 inline-block align-[-1px] text-signal" />}{price(close)}</span>
    <span className={cn('block min-h-[1.25em] text-[12.5px] font-medium tabular-nums', tone(change ?? 0), old && 'opacity-60')}>{change === null ? '–' : pct(change)}</span></span>;
}
