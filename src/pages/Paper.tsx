import {LoaderCircle} from 'lucide-react';
import {useEffect} from 'react';
import {Link} from 'wouter';
import {stockOf} from '@/lib/data';
import {longDay, pct, plural, price, tone} from '@/lib/format';
import {type Now, readPaper, today, type Trade, usePaper, useProfits} from '@/lib/paper';
import {useFeed} from '@/lib/quotes';
import {LiveDot} from '@/parts/LivePrice';
import {at, money, Profit, Side, stateOf} from '@/parts/Paper';
import {chartPath} from '@/parts/Search';
import {Badge, Button, cn} from '@/ui';

const total = (list: (Now | null)[], k: 'before' | 'after' | 'costs') => list.reduce((n, x) => n + (x?.[k] ?? 0), 0);
export function PaperPage() {
  const {view, why} = usePaper();
  useEffect(() => { document.title = 'Paper trading, GenOne Charts'; void readPaper(); }, []);
  if (!view) return <div className="grid h-full place-content-center justify-items-center gap-3 p-6 text-center" role="status">{!why ? <LoaderCircle className="animate-spin text-dim" /> : <><h1 className="display text-[22px]">Paper trades can’t be reached just now</h1><p className="max-w-md text-dim">{why === 'not-set-up' ? 'This website is not connected to the server that makes them.' : why}</p><Button kind="main" onClick={() => void readPaper()}>Try again</Button></>}</div>;
  const days = [...Map.groupBy(view.trades, t => t.day)].sort((a, b) => b[0].localeCompare(a[0]));
  return <div className="h-full overflow-y-auto"><div className="mx-auto max-w-[1180px] space-y-4 px-6 pt-6 pb-16 max-md:px-4">
    <header className="pb-2"><h1 className="display text-[34px] max-sm:text-[28px]">Paper trading</h1><p className="mt-1.5 text-dim">Pretend trades at real live prices. No real order is ever placed.</p></header>
    {why && <p role="alert" className="text-signal">The newest state could not be read: {why}. It keeps trying.</p>}
    {days.length ? days.map(([day, trades]) => <Day key={day} day={day} trades={trades} />) : <p className="card px-6 py-10 text-center text-dim">No paper trades yet.</p>}
    <p className="text-[12.5px] text-dim">Costs: {view.costs}. Slippage is not included. Percentages are of your own money in the trade.</p>
  </div></div>;
}
function Day({day, trades}: {day: string; trades: Trade[]}) {
  const now = useProfits(trades), live = useFeed(f => f.status === 'live'), n = (s: Trade['status']) => trades.filter(t => t.status === s).length, after = total(now, 'after'), margin = trades.reduce((m, t) => m + (t.status === 'open' || t.status === 'closed' ? t.margin : 0), 0);
  const tile = (name: string, value: string, color = '') => <div><dt className="text-[12.5px] text-dim">{name}</dt><dd className={cn('text-[17px] font-semibold tabular-nums', color)}>{value}</dd></div>;
  return <section aria-label={`Trades of ${longDay(day)}`} className={cn('card overflow-hidden', day === today() && 'lit')}>
    <div className="flex flex-wrap items-end gap-x-10 gap-y-4 p-5">
      <div className="mr-auto"><h2 className="text-dim">{n('open') > 0 && <LiveDot on={live} className="mr-2.5" />}{day === today() ? 'Today' : longDay(day)}, after costs</h2><p className={cn('display text-[32px] tabular-nums', tone(after))}>{money(after)}{margin > 0 && <span className="ml-2 text-[16px]">{pct(after / margin * 100)}</span>}</p></div>
      <dl className="flex flex-wrap gap-x-8 gap-y-3">{tile('Before costs', money(total(now, 'before')))}{tile('Costs', `₹${price(total(now, 'costs'))}`)}{tile('Open', String(n('open')))}{tile('Closed', String(n('closed')))}{n('waiting') > 0 && tile('Waiting', String(n('waiting')))}{tile('Making money', `${now.filter(x => x && x.after > 0).length} of ${now.filter(Boolean).length}`)}</dl>
    </div>
    <div className="overflow-x-auto border-t"><table className="w-full min-w-[860px] text-right [&_td]:border-t [&_td]:px-3 [&_td]:py-2.5 [&_th]:px-3 [&_th]:py-2 [&_th]:text-[12.5px] [&_th]:font-normal [&_th]:text-dim [&_tr>*:first-child]:pl-5 [&_tr>*:first-child]:text-left [&_tr>*:last-child]:pr-5">
      <thead><tr><th>Stock</th><th>P&amp;L</th><th>Shares</th><th>Entry</th><th>Stop</th><th>Target</th><th className="whitespace-nowrap">Now or exit</th><th>State</th></tr></thead>
      <tbody>{trades.map((t, i) => <tr key={t.id} className={cn(t.status === 'closed' && 'bg-raise/40')}>
        <td><Link href={chartPath(t.symbol)} className="flex items-center gap-3"><Badge symbol={t.symbol} size={32} /><span className="min-w-0"><span className="flex items-center gap-2 font-semibold">{t.symbol}<Side trade={t} /></span><span className="block max-w-52 truncate text-[12.5px] text-dim">{stockOf(t.symbol)?.name}</span></span></Link></td>
        <td className="whitespace-nowrap"><Profit now={now[i]} /></td>
        <td title={`₹${price(t.margin)} of own money, ${t.leverage} times as large with leverage`}>{t.quantity ?? '–'}</td>
        <td>{t.entry === null ? '–' : <>{price(t.entry)}<span className="block text-[12.5px] text-dim">{at(t.entry_at!)}</span></>}</td>
        <td>{t.stop !== null ? price(t.stop) : t.stop_percent !== null ? `${t.stop_percent}%` : 'None'}</td><td>{t.target !== null ? price(t.target) : t.target_percent !== null ? `${t.target_percent}%` : 'None'}</td>
        <td>{now[i] ? price(now[i]!.price) : '–'}{t.exit_at && t.exit !== null && <span className="block text-[12.5px] text-dim">{at(t.exit_at)}</span>}</td>
        <td className={cn(t.status !== 'open' && 'text-dim')} title={t.late ? 'Read from the candles afterwards, because live prices were interrupted' : undefined}>{stateOf(t)}{t.late && ' (late)'}{t.status === 'open' && <span className="block text-[12.5px] text-dim">until {t.exit_time}</span>}</td></tr>)}</tbody></table></div>
    <p className="sr-only">{plural(trades.length, 'trade')}</p>
  </section>;
}
