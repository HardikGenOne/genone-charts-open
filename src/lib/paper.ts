// The paper trades, as the engine on Render has them. It trades and sends the messages; the pages only show them. Never for guests.
import {useEffect} from 'react';
import {create} from 'zustand';
import {profit as profitOf, type Trade as Row} from '../../server/alerts/paper';
import {dateOf} from './format';
import {useFeed, watchQuotes} from './quotes';
import {ask, now, site} from './site';

type Dates = 'entry_at' | 'exit_at' | 'checked' | 'told_entry' | 'told_exit';
export type Trade = Omit<Row, Dates> & Record<Dates, string | null>;
export interface View { trades: Trade[]; prices: Record<string, {price: number; at: string}>; costs: string }
/** view stays null while the website has no paper trading, and for guests */
export const usePaper = create<{view: View | null; why: string}>()(() => ({view: null, why: ''}));

export const today = () => dateOf(now() / 1000 + 19_800);
/** Still to begin or to end today */
export const running = (t: Trade) => t.day === today() && (t.status === 'waiting' || t.status === 'open');
/** The newest trade of a stock today */
export const tradeOf = (view: View | null, symbol: string) => view?.trades.findLast(t => t.symbol === symbol && t.day === today());
export const act = (t: Trade) => (t.side === 'buy' ? 'BUY' : 'SELL');
/** Entry, stop and target of an open trade, as text so that the same ones draw nothing */
export function paperLines(view: View | null, symbol: string) {
  const t = tradeOf(view, symbol);
  if (t?.status !== 'open') return '';
  return JSON.stringify([[t.entry, `Paper ${act(t)}`, 'accent'], ...(t.stop !== null ? [[t.stop, 'Stop', 'down']] : []), ...(t.target !== null ? [[t.target, 'Target', 'up']] : [])]);
}
export interface Now { price: number; old: boolean; before: number; after: number; costs: number; percent: number }
/** The profit of each trade: at the live price while it is open, at its exit after that. null before it began */
export function useProfits(trades: Trade[]): (Now | null)[] {
  const quotes = useFeed(f => f.quotes), closed = useFeed(f => f.status === 'closed'), prices = usePaper(s => s.view?.prices), list = [...new Set(trades.filter(t => t.status === 'open').map(t => t.symbol))].sort().join(',');
  useEffect(() => { const stops = list ? list.split(',').map(watchQuotes) : []; return () => stops.forEach(f => f()); }, [list]);
  return trades.map(t => {
    const live = quotes[t.symbol], price = t.status === 'closed' ? t.exit : t.status === 'open' ? live?.price ?? prices?.[t.symbol]?.price ?? t.entry : null;
    return price === null ? null : {price, old: t.status === 'open' && !closed && (!live || live.stale), ...profitOf(t as unknown as Row, price)};
  });
}

let turn = 0;
export async function readPaper() {
  const own = ++turn;
  try {
    const r = await ask('/api/paper', {signal: AbortSignal.timeout(95_000)});
    if (!r.headers.get('content-type')?.includes('json')) throw new Error('not-set-up');
    const view = await r.json();
    if (!r.ok || !Array.isArray(view.trades)) throw new Error(view.error ?? `The website answered ${r.status}`);
    if (own === turn) usePaper.setState({view, why: ''});
  } catch (e) { if (own === turn) usePaper.setState({why: (e as Error).message}); }
}
/** Keeps the trades up to date while the page is visible. Used once, around all pages */
export function usePaperFeed() {
  useEffect(() => {
    if (site.guest) return;
    let timer = 0, over = false;
    const next = async () => { clearTimeout(timer); if (document.visibilityState === 'visible') await readPaper(); if (!over) { clearTimeout(timer); timer = window.setTimeout(next, usePaper.getState().view?.trades.some(running) ? 4000 : 60_000); } }, back = () => { if (document.visibilityState === 'visible') void next(); };
    void next();
    document.addEventListener('visibilitychange', back);
    return () => { over = true; clearTimeout(timer); document.removeEventListener('visibilitychange', back); };
  }, []);
}
