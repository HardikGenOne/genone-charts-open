// Live prices. However many places on the page show one, there is a single question every 2 seconds, and only while the page is visible.
import {useEffect} from 'react';
import {create} from 'zustand';
import {ask} from './site';

export interface Quote { price: number; traded: string; stale: boolean }
interface Page { status: 'waiting' | 'live' | 'stale' | 'closed'; quotes: {symbol: string; ltp: number | null; last_trade_timestamp: string | null; stale: boolean}[] }
export interface Feed {
  status: 'starting' | 'off' | 'failed' | Page['status']; quotes: Record<string, Quote>;
  /** How often the market has closed while the page was open: closing prices are asked for again after each */
  closings: number;
}
export const useFeed = create<Feed>()(() => ({status: 'starting', quotes: {}, closings: 0}));

/** Takes in an answer, or null for a failed question. Prices only move while the market is live; an old one stays, marked as stale. */
export function take(feed: Feed, page: Page | null): Feed {
  const quotes = {...feed.quotes}, status = page?.status ?? 'failed';
  if (!page || status === 'stale') { for (const [s, q] of Object.entries(quotes)) if (!q.stale) quotes[s] = {...q, stale: true}; }
  else if (status !== 'closed') for (const q of page.quotes) {
    const old = quotes[q.symbol];
    if (status === 'live' && !q.stale && q.ltp !== null && q.last_trade_timestamp) { if (!old || old.stale || old.price !== q.ltp || old.traded !== q.last_trade_timestamp) quotes[q.symbol] = {price: q.ltp, traded: q.last_trade_timestamp, stale: false}; }
    else if (old && !old.stale) quotes[q.symbol] = {...old, stale: true};
  }
  return {status, quotes, closings: feed.closings + (status === 'closed' && !['closed', 'starting', 'off'].includes(feed.status) ? 1 : 0)};
}

const wanted = new Map<string, number>();                  // stock -> how many places show it
let running = false, wake = () => {};
const visible = () => document.visibilityState === 'visible';
async function run() {
  if (running) return;
  running = true;
  for (let failures = 0; wanted.size && visible();) {
    const began = Date.now();
    let gap = 2000;
    try {
      const symbols = [...wanted.keys()].sort(), r = await ask('/api/market/quotes' + (wanted.has('*') || symbols.length > 150 ? '' : `?${new URLSearchParams({symbols: symbols.join(',')})}`), {signal: AbortSignal.timeout(35_000)});
      const page = await r.json() as Page & {error?: string};
      if (page.error === 'not-set-up') { useFeed.setState({status: 'off'}); gap = 30_000; }
      else if (!r.ok || !Array.isArray(page.quotes)) throw new Error(page.error);
      else { failures = 0; useFeed.setState(take(useFeed.getState(), page)); if (page.status === 'closed' || page.status === 'waiting') gap = 10_000; }
    } catch { useFeed.setState(take(useFeed.getState(), null)); gap = Math.min(30_000, 2000 * 2 ** failures++); }
    await new Promise<void>(done => { const t = setTimeout(done, Math.max(250, gap - (Date.now() - began))); wake = () => { clearTimeout(t); done(); }; });
  }
  running = false;
}
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { wake(); void run(); });

/** Keeps the price of a stock coming, or of all with *. Returns how to stop. */
export function watchQuotes(symbol: string) {
  if (!wanted.has(symbol)) wake();
  wanted.set(symbol, (wanted.get(symbol) ?? 0) + 1);
  void run();
  return () => { const n = wanted.get(symbol)! - 1; if (n) wanted.set(symbol, n); else wanted.delete(symbol); };
}
/** The live price of a stock, while the component is on the page. Nothing until the market has been live. */
export function useQuote(symbol: string): Quote | undefined {
  useEffect(() => watchQuotes(symbol), [symbol]);
  return useFeed(f => f.quotes[symbol]);
}
