import {Link} from 'wouter';
import {type StockInfo, stockOf} from '@/lib/data';
import {useFresh} from '@/lib/fresh';
import {toggleWatch, useStore} from '@/lib/store';
import {Badge, Button, cn, Star} from '@/ui';
import {PriceTag} from './LivePrice';
import {chartPath, cprName, openSearch, widthOf} from './Search';

export function Watchlist({current}: {current: string}) {
  const watch = useStore(s => s.watch), stocks = watch.flatMap(x => stockOf(x) ?? []);
  if (!stocks.length) return <div className="space-y-3 p-4 leading-relaxed text-dim"><p>Click the star beside a stock’s name to keep it here.</p><Button kind="soft" className="text-text" onClick={() => openSearch()}>Search stocks</Button></div>;
  return <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
    {stocks.map(s => <Row key={s.symbol} info={s} current={s.symbol === current} />)}
  </div>;
}
function Row({info, current}: {info: StockInfo; current: boolean}) {
  const s = useFresh(info);
  return <div className={cn('relative flex items-center gap-3 rounded-xl px-2.5 py-2.5 transition-colors hover:bg-raise', current && 'bg-raise')}>
      <Badge symbol={s.symbol} size={34} /><span className="min-w-0 flex-1"><Link href={chartPath(s.symbol)} className="block truncate font-semibold after:absolute after:inset-0">{s.symbol}</Link><span className="block text-[12.5px] text-dim">{cprName(s)} {widthOf(s)}</span></span>
      <PriceTag of={s} className="text-right" />
      <button type="button" aria-label={`Remove ${s.symbol} from the watchlist`} onClick={() => toggleWatch(s.symbol)} className="relative z-10 grid size-8 place-items-center rounded-full hover:bg-hover"><Star on /></button></div>;
}
