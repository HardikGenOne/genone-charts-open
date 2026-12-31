// The newest candles, from the live market data API by way of our own server. They are added after the stored ones, for the
// chart only: backtests keep using the stored files.
import type {Bar, Day} from '@/engine/rules.js';
import {freshCloses, type Stock} from './data';
import {cprOf} from './days';
export {cprOf};
import {dateOf, seconds} from './format';
import {ask, now} from './site';

export interface Candle { timestamp: string; session_date: string; open: number; high: number; low: number; close: number; volume: number | null; complete: boolean }
/** A candle the live prices are still changing, and the time of the last trade put into it */
export interface Forming extends Candle { tick?: number }
export class MarketError extends Error {}
const IST = 19_800;                                        // candle times on this site are Indian clock times stored as if they were UTC
export const dayAfter = (date: string, n = 1) => dateOf(seconds(date) + n * 86400);
export const today = () => dateOf(now() / 1000 + IST);

/** All candles from one Indian date up to, not including, another */
export async function loadCandles(symbol: string, interval: '5m' | '1h' | '1d', from: string, to: string, signal?: AbortSignal): Promise<Candle[]> {
  const all = new Map<string, Candle>();
  // The API gives a year at most in one question
  for (let a = from; a < to; a = dayAfter(a, 360)) {
    const end = dayAfter(a, 360) < to ? dayAfter(a, 360) : to;
    for (let cursor: string | null = null, before = ''; ;) {
      const r: Response = await ask(`/api/candles/${encodeURIComponent(symbol)}?${new URLSearchParams({interval, from: a, to: end, ...(cursor && {cursor})})}`, {signal});
      const page = await r.json().catch(() => ({})) as {candles?: Candle[]; next_cursor?: string | null; error?: string};
      if (!r.ok || !page.candles) throw new MarketError(page.error ?? `The website answered ${r.status}`);
      for (const c of page.candles) all.set(c.timestamp, c);
      cursor = page.next_cursor ?? null;
      if (!cursor || cursor === before) break;
      before = cursor;
    }
  }
  return [...all.values()].sort((a, b) => a.timestamp.localeCompare(b.timestamp));
}
const barOf = (c: Candle, time: number): Bar => [time, c.open, c.high, c.low, c.close, c.volume ?? 0];
const timeOf = (iso: string) => Date.parse(iso) / 1000 + IST;

/** Puts a trade into its 5-minute candle, or starts the next one. Returns the candle's time, or null if the trade changes nothing. */
export function tick(five: Map<number, Forming>, price: number, traded: string): number | null {
  const t = timeOf(traded), minute = t % 86400 / 60, start = t - t % 300, c = five.get(start);
  if (!(minute >= 555 && minute < 930)) return null;       // before 09:15 and from 15:30 there are no candles
  if (c) {
    if (c.complete || (c.tick ?? 0) > t || (c.tick === t && c.close === price)) return null;
    five.set(start, {...c, high: Math.max(c.high, price), low: Math.min(c.low, price), close: price, tick: t});
  } else {
    if ([...five.keys()].some(k => k > start)) return null; // a late trade of a candle that is already over
    five.set(start, {timestamp: new Date((start - IST) * 1000).toISOString(), session_date: dateOf(start), open: price, high: price, low: price, close: price, volume: null, complete: false, tick: t});
  }
  return start;
}
/** Takes in the API's candles. They win, except that an unfinished one can be up to a minute behind the live prices. Returns the first changed candle's time. */
export function merge(five: Map<number, Forming>, candles: Candle[], time = now() / 1000 + IST): number | null {
  let first: number | null = null;
  for (const c of candles) {
    const t = timeOf(c.timestamp), mine = five.get(t), ahead = mine?.tick !== undefined && !c.complete && time - mine.tick < 90;
    const next: Forming = ahead ? {...c, high: Math.max(c.high, mine.high), low: Math.min(c.low, mine.low), close: mine.close, tick: mine.tick} : {...c, tick: mine?.tick};
    if (!mine || (['open', 'high', 'low', 'close', 'volume'] as const).some(k => mine[k] !== next[k])) first = Math.min(first ?? t, t);
    five.set(t, next);
  }
  return first;
}

/** The stock with newer days added at its end. Each new day's CPR comes from the day before it: the first from the stock list. */
export function extend(stock: Stock, five: Candle[], daily: Candle[]): Stock {
  const fresh = five.filter(c => c.session_date > stock.info.to).sort((a, b) => a.timestamp.localeCompare(b.timestamp)), end = fresh[fresh.length - 1];
  if (!fresh.length) return stock;
  const bars = [...stock.bars], index = new Map(stock.index), days = [...stock.days], byDay = new Map<string, Bar>();
  // The exchange's own daily candle, where there is one. Its close differs a little from the last 5-minute close, and the stored CPRs are made from it.
  for (const c of daily) if (c.complete && c.session_date > stock.info.to) byDay.set(c.session_date, barOf(c, seconds(c.session_date)));
  for (const [date, candles] of Map.groupBy(fresh, c => c.session_date)) {
    const own = candles.map(c => barOf(c, timeOf(c.timestamp))), last = days[days.length - 1];
    let [bottom, pivot, top] = stock.info.next;
    if (last.date !== stock.info.to) {
      const old = bars.slice(index.get(last.start));
      [bottom, pivot, top] = cprOf(Math.max(...old.map(b => b[2])), Math.min(...old.map(b => b[3])), byDay.get(last.date)?.[4] ?? old[old.length - 1][4]);
    }
    for (const b of own) { index.set(b[0], bars.length); bars.push(b); }
    days.push({date, cpr_bottom: bottom, pivot, cpr_top: top, width_pct: (top - bottom) / pivot * 100, base: '', narrower: null, wider: null, zones: [], start: own[0][0], end: own[own.length - 1][0]});
  }
  const {symbol, tick, jumps, info} = stock, breaks = [...stock.breaks, ...freshCloses(days.slice(stock.days.length), d => bars.slice(index.get(d.start), index.get(d.end)! + 1))]
    .filter(([t]) => end.complete || t < timeOf(end.timestamp));   // a candle has only broken out once it has closed
  return {symbol, tick, jumps, info, bars, index, days, breaks, breakAt: new Map(breaks), daily: byDay, barsOf: (d: Day) => bars.slice(index.get(d.start), index.get(d.end)! + 1)};
}
