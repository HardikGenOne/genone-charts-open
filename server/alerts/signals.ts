// Alerts on closed candles: a price, the CPR, the RSI, an SMA or a drawn line. The values are the ones the chart shows: the RSI comes from the
// same code, and longer candles are made from the 5-minute ones in the same way.
import {type Bar, rsiOf} from '../../src/engine/rules.js';
import {type Calendar, lineAt, Plain} from './lines';
import type {Alert, Hit} from './rules';

export interface Candle { timestamp: string; session_date: string; open: number; high: number; low: number; close: number; volume: number | null; complete: boolean }
const IST = 19_800, Open = 555, Close = 930;               // candle times are Indian clock times stored as if they were UTC, as on the chart
const timeOf = (iso: string) => Date.parse(iso) / 1000 + IST, dateOf = (t: number) => new Date(t * 1000).toISOString().slice(0, 10), minuteOf = (t: number) => Math.floor(t % 86400 / 60);

/** The same as cprOf in src/lib/market.ts */
export function cpr(high: number, low: number, close: number) {
  const pivot = (high + low + close) / 3, middle = (high + low) / 2, other = 2 * pivot - middle;
  return {bottom: Math.min(other, middle), pivot, top: Math.max(other, middle)};
}
/** How many calendar days of candles an alert needs. The start of an RSI has faded away after 12 times its length */
export const daysNeeded = (a: Pick<Alert, 'kind' | 'minutes' | 'length'>) => {
  const bars = a.kind === 'rsi' ? a.length! * 12 : a.kind === 'sma' ? a.length! + 2 : 2;
  return Math.ceil(bars * a.minutes! / 375 * 1.6) + 12;
};

interface Closed { bar: Bar; end: number }
/** Candles of the wanted length that are over. now: Indian clock time in seconds, a little in the past so that the last trades are in */
export function closed(five: Candle[], daily: Candle[], minutes: number, now: number): Closed[] {
  const groups = new Map<number, Bar>();
  for (const c of five) {
    const t = timeOf(c.timestamp), m = minuteOf(t), day = Math.floor(t / 86400);
    if (m < Open || m >= Close) continue;
    const start = day * 86400 + (Open + Math.floor((m - Open) / minutes) * minutes) * 60, g = groups.get(start);
    if (!g) groups.set(start, [start, c.open, c.high, c.low, c.close, c.volume ?? 0]);
    else { g[2] = Math.max(g[2], c.high); g[3] = Math.min(g[3], c.low); g[4] = c.close; g[5] += c.volume ?? 0; }
  }
  // A day's own candle from the exchange, where there is one: its close differs a little from the last 5-minute close
  if (minutes === 375) for (const c of daily) if (c.complete) groups.set(Date.parse(c.session_date) / 1000 + Open * 60, [Date.parse(c.session_date) / 1000 + Open * 60, c.open, c.high, c.low, c.close, c.volume ?? 0]);
  return [...groups.values()].sort((a, b) => a[0] - b[0]).map(bar => ({bar, end: Math.min(bar[0] + minutes * 60, Math.floor(bar[0] / 86400) * 86400 + Close * 60)})).filter(c => c.end <= now);
}
/** The CPR of each day, from the day before it */
function cprs(five: Candle[], daily: Candle[]) {
  const days = closed(five, [], 375, Infinity).map(c => c.bar), close = new Map(daily.filter(c => c.complete).map(c => [c.session_date, c.close])), out = new Map<string, ReturnType<typeof cpr>>();
  days.forEach((d, i) => { const b = days[i - 1]; if (b) out.set(dateOf(d[0]), cpr(b[2], b[3], close.get(dateOf(b[0])) ?? b[4])); });
  return out;
}

/** Every candle since the alert was ready at whose close it goes off, oldest first. Crossing means: not beyond the level at the close before, and beyond it now. */
export function crossings(a: Alert, five: Candle[], daily: Candle[], now: number, calendar: Calendar = Plain): Hit[] {
  const bars = closed(five, daily, a.minutes!, now), since = +a.since / 1000 + IST, up = a.direction === 'above', out: Hit[] = [];
  const rsi = a.kind === 'rsi' ? rsiOf(bars.map(c => c.bar), a.length!) : null, levels = a.kind === 'cpr' ? cprs(five, daily) : null;
  const sum = [0]; if (a.kind === 'sma') for (const {bar} of bars) sum.push(sum[sum.length - 1] + bar[4]);
  const sma = (i: number) => (i + 1 >= a.length! ? (sum[i + 1] - sum[i + 1 - a.length!]) / a.length! : undefined);
  /** What is compared with what at a candle's close */
  const at = (i: number): [number | undefined, number | undefined] => { const b = bars[i].bar; return a.kind === 'rsi' ? [rsi!.get(b[0]), a.level] : [b[4], a.kind === 'line' ? lineAt(a.shape!, b[0], calendar) : a.kind === 'sma' ? sma(i) : a.kind === 'cpr' ? levels!.get(dateOf(b[0]))?.[a.line!] : a.level]; };
  for (let i = 1; i < bars.length; i++) {
    if (bars[i].end <= since) continue;
    const [v, level] = at(i), first = a.kind === 'cpr' && dateOf(bars[i].bar[0]) !== dateOf(bars[i - 1].bar[0]);
    // The CPR is new each day, so a day's first candle is compared with its own open
    const [v0, level0] = first ? [bars[i].bar[1], level] : at(i - 1);
    if (v === undefined || level === undefined || v0 === undefined || level0 === undefined) continue;
    if (up ? v > level && v0 <= level0 : v < level && v0 >= level0) out.push({price: bars[i].bar[4], at: new Date((bars[i].end - IST) * 1000), late: false, ...(a.kind === 'line' && {level})});
  }
  return out;
}
