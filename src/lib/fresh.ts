// The stock list brought up to now: the days after the stored files, live prices on top, and the CPR that belongs to them.
// The API gives past days one stock at a time, so all 497 take a few minutes. That is done once per finished day, and kept in the browser.
import {useEffect, useMemo} from 'react';
import {create} from 'zustand';
import {addedTo, type StockInfo, stockOf, theList} from './data';
import {dateOf, seconds} from './format';
import {type Candle, cprOf, dayAfter, loadCandles, MarketError, today} from './market';
import {type Feed, type Quote, useFeed, watchQuotes} from './quotes';
import {kept as keptAs, now as clock, site} from './site';
import {useStore} from './store';

/** A day after the stored files. final: from the exchange's own daily candle, or all of its candles are complete. */
export type DayBar = [date: string, high: number, low: number, close: number, final: boolean];
export interface Kept { key: string; bars: DayBar[] }
export interface Fresh extends StockInfo {
  /** Whether the CPR in "next" is for the day shown, or for the one after it */
  cpr: 'today' | 'next';
  /** false while the days before are still being read: there is no change on the day yet, and the CPR is an old one */
  ready: boolean; quote?: Quote;
}
const minuteNow = () => (clock() / 1000 + 19_800) % 86400 / 60;

export function daysOf(candles: Candle[], daily: boolean, now = today(), minute = minuteNow()): DayBar[] {
  return [...Map.groupBy(candles, c => c.session_date)].filter(([d]) => d < now || (d === now && minute >= 930)).sort((a, b) => a[0].localeCompare(b[0]))
    .map(([d, c]) => [d, Math.max(...c.map(x => x.high)), Math.min(...c.map(x => x.low)), c[c.length - 1].close, daily || c.every(x => x.complete)]);
}
/** key: the newest finished day the API has, or null while that is not known */
export function freshInfo(info: StockInfo, kept: Kept | undefined, key: string | null, quote: Quote | undefined, status: Feed['status'], now = today()): Fresh {
  const bars = kept?.bars ?? [], last = bars[bars.length - 1], newest = key?.slice(0, 10) ?? '', ready = !!key && (newest <= info.to || kept?.key === key || last?.[0] === newest);
  const base = bars.findLast(b => b[0] < now || b[4]), day = quote && dateOf(Date.parse(quote.traded) / 1000 + 19_800);
  // After the close the last candle has the final word
  const live = quote && !(status === 'closed' && last && last[0] >= day!) ? quote : undefined, to = live ? day! : last?.[0] ?? info.to;
  const before = live ? bars.findLast(b => b[0] < to)?.[3] ?? info.close : bars[bars.length - 2]?.[3] ?? info.close, close = live?.price ?? last?.[3] ?? info.close;
  const cpr = base && cprOf(base[1], base[2], base[3]), closes = bars.filter(b => b[0] < to || !live).map(b => b[3]);
  return {...info, close, to, quote: live, ready, change: live ? (ready ? (close / before - 1) * 100 : null) : last ? (close / before - 1) * 100 : info.change,
    next: cpr ? [cpr[0], cpr[1], cpr[2], (cpr[2] - cpr[0]) / cpr[1] * 100] : info.next, cpr: to > (base?.[0] ?? info.to) || status === 'live' ? 'today' : 'next',
    spark: [...info.spark, ...closes, ...(live ? [close] : [])].slice(-info.spark.length)};
}

/** A stock at the close of an earlier day, or null if that day is not known */
function closeOf(info: StockInfo, kept: Kept | undefined, day: string): Fresh | null {
  const bars = (kept?.bars ?? []).filter(b => b[0] <= day), last = bars[bars.length - 1];
  if (!last) return info.to === day ? {...info, cpr: 'next', ready: true} : null;
  if (last[0] !== day) return null;
  const cpr = cprOf(last[1], last[2], last[3]);
  return {...info, to: day, close: last[3], change: (last[3] / (bars[bars.length - 2]?.[3] ?? info.close) - 1) * 100, cpr: 'next', ready: true,
    next: [cpr[0], cpr[1], cpr[2], (cpr[2] - cpr[0]) / cpr[1] * 100], spark: [...info.spark, ...bars.map(b => b[3])].slice(-info.spark.length)};
}
export interface Board { day: string; stocks: Fresh[]; moved: Fresh[]; loaded: number; newest: string }
/** The whole market on one day: the newest one that is known for nearly every stock. A few stocks are never shown as if they were the market.
 *  stocks: all with their CPR. moved: those with a change that day. loaded: how many already have the newest day. */
export function boardOf(fresh: Fresh[], days: Record<string, Kept>, key: string | null): Board {
  const enough = fresh.length * 0.95, newest = fresh.reduce((a, s) => (s.to > a ? s.to : a), key?.slice(0, 10) ?? ''), moved = fresh.filter(s => s.to === newest && s.change !== null), loaded = moved.length;
  if (loaded >= enough) { const ready = fresh.filter(s => s.ready); return {day: newest, stocks: ready.length >= enough ? ready : fresh, moved, loaded, newest}; }
  const past = [...new Set(fresh.flatMap(s => [stockOf(s.symbol)!.to, ...(days[s.symbol]?.bars ?? []).map(b => b[0])]))].filter(d => d < newest).sort().reverse();
  for (const day of past) { const then = fresh.flatMap(s => closeOf(stockOf(s.symbol)!, days[s.symbol], day) ?? []); if (then.length >= enough) return {day, stocks: then, moved: then.filter(s => s.change !== null), loaded, newest}; }
  return {day: newest, stocks: fresh, moved, loaded, newest};
}

// ───── Reading the days ─────
const Place = keptAs('genone-days'), probe = () => (site.guest ? theList().stocks[0].symbol : 'HDFCBANK');
const read = (): Record<string, Kept> => { try { const k = JSON.parse(localStorage.getItem(Place) ?? ''); return k.version === theList().version + addedTo() ? k.days : {}; } catch { return {}; } };
const save = () => { try { localStorage.setItem(Place, JSON.stringify({version: theList().version + addedTo(), days: useDays.getState().days})); } catch { /* it is read again next time */ } };
export const useDays = create<{days: Record<string, Kept>; key: string | null}>()(() => ({days: {}, key: null}));

const wanted = new Map<string, number>();                  // stock, or * for all -> how many places show it
let started = false, reading = false, asking = false, asked = 0;
/** What the newest finished day is, and whether the exchange's daily candle of it is there. When that changes, every stock is read again. */
async function look() {
  if (asking) return;
  asking = true; asked = Date.now();
  try {
    const from = dateOf(seconds(today()) - 12 * 86400), to = dayAfter(today()), [hours, daily] = await Promise.all([loadCandles(probe(), '1h', from, to), loadCandles(probe(), '1d', from, to)]);
    const last = daysOf(hours, false).pop();
    if (last) useDays.setState({key: `${last[0]} ${daily.some(d => d.complete && d.session_date === last[0]) ? 'daily' : last[4] ? 'hours' : 'early'}`});
  } catch { asked = Date.now() - 570_000; /* asked again in half a minute: the server may still be waking up */ } finally { asking = false; }
  void readAll();
}
async function readAll() {
  if (reading) return;
  reading = true;
  let failures = 0, got: Record<string, Kept> = {};
  const failed = new Set<string>(), keep = () => { if (Object.keys(got).length) { useDays.setState(s => ({days: {...s.days, ...got}})); got = {}; } };
  const needs = (s: string) => { const {key, days} = useDays.getState(), info = stockOf(s); return !!key && !!info && key.slice(0, 10) > info.to && (got[s] ?? days[s])?.key !== key && !failed.has(s) && !busy.has(s); }, busy = new Set<string>();
  const next = () => { const own = [...wanted.keys()].find(s => s !== '*' && needs(s)); if (own || !wanted.has('*')) return own; const {last, recent, watch} = useStore.getState(); return [last, ...watch, ...recent, ...theList().stocks.map(s => s.symbol)].find(needs); };
  // Two at a time: more would slow the live prices down
  await Promise.all([0, 1].map(async () => {
    for (let s; failures < 5 && (s = next());) {
      const symbol = s, key = useDays.getState().key!, from = dayAfter(stockOf(symbol)!.to), to = dayAfter(today());
      busy.add(symbol);
      try {
        let bars = key.endsWith('daily') ? daysOf((await loadCandles(symbol, '1d', from, to)).filter(c => c.complete), true) : [];
        if (bars[bars.length - 1]?.[0] !== key.slice(0, 10)) bars = daysOf(await loadCandles(symbol, '1h', from, to), false);
        got[symbol] = {key, bars}; failures = 0;
        if (Object.keys(got).length >= 8 || !wanted.has('*')) keep();
      } catch (e) { failed.add(symbol); failures += e instanceof MarketError && e.message === 'not-set-up' ? 5 : 1; }
      busy.delete(symbol);
    }
  }));
  keep(); save();
  reading = false;
}
function want(symbol: string) {
  if (!started) {
    started = true;
    useDays.setState({days: read()});
    setInterval(() => { if (wanted.size && document.visibilityState === 'visible' && Date.now() - asked > 600_000) void look(); }, 20_000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') save(); else if (wanted.size && Date.now() - asked > 600_000) void look(); });
    useFeed.subscribe((now, old) => { if (now.closings !== old.closings) void look(); });
  }
  wanted.set(symbol, (wanted.get(symbol) ?? 0) + 1);
  if (Date.now() - asked > 600_000) void look(); else void readAll();
  const quiet = watchQuotes(symbol);
  return () => { quiet(); const n = wanted.get(symbol)! - 1; if (n) wanted.set(symbol, n); else wanted.delete(symbol); };
}
/** Every stock as it is now, while the component is on the page */
export function useFreshList(): Fresh[] {
  const {stocks} = theList(), {days, key} = useDays(), quotes = useFeed(f => f.quotes), status = useFeed(f => f.status);
  useEffect(() => want('*'), []);
  return useMemo(() => stocks.map(s => freshInfo(s, days[s.symbol], key, quotes[s.symbol], status)), [stocks, days, key, quotes, status]);
}
export function useBoard(fresh: Fresh[]): Board {
  const {days, key} = useDays();
  return useMemo(() => boardOf(fresh, days, key), [fresh, days, key]);
}
export function useFresh(info: StockInfo): Fresh {
  const kept = useDays(s => s.days[info.symbol]), key = useDays(s => s.key), quote = useFeed(f => f.quotes[info.symbol]), status = useFeed(f => f.status);
  useEffect(() => want(info.symbol), [info.symbol]);
  return useMemo(() => freshInfo(info, kept, key, quote, status), [info, kept, key, quote, status]);
}
