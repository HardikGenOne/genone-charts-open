import {Command} from 'cmdk';
import {Search as Glass} from 'lucide-react';
import {Dialog} from 'radix-ui';
import {useEffect, useMemo, useRef, useState} from 'react';
import {create} from 'zustand';
import {useLocation} from 'wouter';
import {findStocks, type StockInfo, stockOf} from '@/lib/data';
import {f2, monthName, pct, price, tone} from '@/lib/format';
import {useFresh} from '@/lib/fresh';
import {useStore} from '@/lib/store';
import {Badge} from '@/ui';

const useSearch = create<{open: boolean; text: string}>(() => ({open: false, text: ''}));
export const openSearch = (text = '') => useSearch.setState({open: true, text});
export const chartPath = (symbol: string, date?: string, /** Entry time, where a day can have several trades */ trade?: number) => `/chart/${encodeURIComponent(symbol)}${date ? `?day=${date}${trade ? `&trade=${trade}` : ''}` : ''}`;
export const financialsPath = (symbol: string) => `/financials/${encodeURIComponent(symbol)}`;

/** The box that opens the search. Typing a letter anywhere opens it too. */
export function SearchBox({big, className = ''}: {big?: boolean; className?: string}) {
  return <button type="button" onClick={() => openSearch()} className={`flex items-center gap-2.5 rounded-full border bg-card text-left text-dim transition-colors hover:border-dim ${big ? 'h-12 px-5 text-[15px]' : 'h-8 px-2.5'} ${className}`}>
    <Glass size={big ? 19 : 15} className="shrink-0" /><span className="flex-1 truncate">Search stocks</span><kbd className="rounded-md bg-raise px-2 py-0.5 font-sans text-[12px] text-accent max-sm:hidden">⌘K</kbd></button>;
}

export function StockSearch() {
  const {open, text} = useSearch(), [at, go] = useLocation(), recent = useStore(s => s.recent), found = useMemo(() => (open ? findStocks(text) : []), [open, text]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') { e.preventDefault(); openSearch(); return; }
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || document.querySelector('[role=dialog],[role=listbox]') || (e.target as HTMLElement).closest('input,select,textarea,[role=combobox],[contenteditable]')) return;
      if (e.key === '/') { e.preventDefault(); openSearch(); } else if (/^[a-z0-9]$/i.test(e.key)) { e.preventDefault(); openSearch(e.key); }
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, []);
  const take = (s: StockInfo) => { useSearch.setState({open: false}); go((at.startsWith('/financials') ? financialsPath : chartPath)(s.symbol)); };
  const last = text.trim() ? [] : recent.flatMap(x => stockOf(x) ?? []);
  const row = (s: StockInfo, group: string) => <Command.Item key={group + s.symbol} value={group + s.symbol} onSelect={() => take(s)} className="mx-2 grid cursor-pointer grid-cols-[2rem_minmax(6.5rem,8.5rem)_1fr_auto] items-center gap-3 rounded-xl px-2.5 py-2 data-[selected=true]:bg-raise max-sm:grid-cols-[2rem_1fr_auto]">
    <Badge symbol={s.symbol} size={30} /><b className="truncate font-semibold">{s.symbol}</b><span className="truncate text-dim max-sm:hidden">{s.name === s.symbol ? '' : s.name}</span>
    <Now info={s} /></Command.Item>;
  return <Dialog.Root open={open} onOpenChange={o => useSearch.setState({open: o})}><Dialog.Portal>
    <Dialog.Overlay className="fixed inset-0 z-40 bg-black/55 backdrop-blur-[2px]" />
    <Dialog.Content aria-describedby={undefined} className="fixed top-[9vh] left-1/2 z-50 w-[min(640px,calc(100vw-24px))] -translate-x-1/2 overflow-hidden rounded-3xl border bg-card shadow-lift outline-none">
      <Dialog.Title className="sr-only">Search stocks</Dialog.Title>
      <Command shouldFilter={false} loop label="Search stocks">
        <Command.Input autoFocus value={text} onValueChange={t => useSearch.setState({text: t})} placeholder="Company name or code" className="h-16 w-full border-b bg-transparent px-5 text-[19px] outline-none placeholder:text-dim" />
        <Command.List key={text} className="h-[min(480px,60vh)] overflow-y-auto py-1.5 [&_[cmdk-group-heading]]:px-4 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-[12.5px] [&_[cmdk-group-heading]]:text-dim">
          <Command.Empty className="px-4 py-6 text-dim">No stock matches “{text}”. Try part of the company name or its NSE code.</Command.Empty>
          {last.length > 0 && <Command.Group heading="Recent">{last.map(s => row(s, 'r:'))}</Command.Group>}
          {found.length > 0 && (last.length ? <Command.Group heading={`All ${found.length} stocks`}>{found.map(s => row(s, 'a:'))}</Command.Group> : found.slice(0, text ? 60 : 500).map(s => row(s, 'a:')))}
        </Command.List>
      </Command>
    </Dialog.Content>
  </Dialog.Portal></Dialog.Root>;
}
/** The live price is asked for only once a row is in view */
function Now({info}: {info: StockInfo}) {
  const box = useRef<HTMLSpanElement>(null), [seen, setSeen] = useState(false);
  useEffect(() => { const o = new IntersectionObserver(e => { if (e.some(x => x.isIntersecting)) { setSeen(true); o.disconnect(); } }); o.observe(box.current!); return () => o.disconnect(); }, []);
  return <span ref={box} className="text-right tabular-nums">{seen ? <Live info={info} /> : <Figures {...info} />}</span>;
}
const Live = ({info}: {info: StockInfo}) => <Figures {...useFresh(info)} />;
const Figures = ({close, change}: {close: number; change: number | null}) => <>{price(close)} <span className={`inline-block w-16 ${tone(change ?? 0)}`}>{change === null ? '' : pct(change)}</span></>;
export const since = (s: StockInfo) => `Data from ${monthName(s.from)}`;
export const cprName = (s: {cpr: 'today' | 'next'}) => (s.cpr === 'today' ? 'Today’s CPR' : 'Next CPR');
export const widthOf = (s: StockInfo) => f2(s.next[3]) + '%';
