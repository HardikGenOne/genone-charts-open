// The days after the stored files. A separate updater adds one file for each finished session: days.json lists
// them with every stock's open, high, low and close, and days/DATE-ID.json holds that day's 5-minute candles of all stocks.
// They are joined to a stock where its file is read, so charts, the Home page, backtests and Python code all see the same days.
import type {Bar, Day, RawStock, Zone} from '@/engine/rules.js';
import {seconds} from './format';

type Candle = [slot: number, open: number, high: number, low: number, close: number, volume: number];
export interface DayFile { date: string; closes: Record<string, number>; stocks: Record<string, Candle[]> }
export interface DayEntry {
  date: string; file: string;
  /** The last number is 1 for the exchange's own close, 0 while it is an estimate */
  stocks: Record<string, [open: number, high: number, low: number, close: number, official: number]>;
}
/** What joins new days to a stock: the close of its last stored day, and the files */
export interface Added { close: number; files: string[]; to: string }

const Ranked = 20, Oldest = 20, Short = 60;
const six = (x: number) => Math.round(x * 1e6) / 1e6;
export function cprOf(high: number, low: number, close: number): [bottom: number, pivot: number, top: number] {
  const pivot = (high + low + close) / 3, middle = (high + low) / 2, other = 2 * pivot - middle;
  return [Math.min(other, middle), pivot, Math.max(other, middle)];
}
/** The stock with these days at its end, prepared exactly like the stored ones */
export function addDays(raw: RawStock, close: number, files: DayFile[]): RawStock {
  const bars = [...raw.bars], index = new Map(raw.index), days = [...raw.days], jumps = [...raw.jumps];
  const between = (d: Day) => bars.slice(index.get(d.start), index.get(d.end)! + 1), widths = days.flatMap(d => d.width_pct ?? []).slice(-Ranked);
  let end = close;
  for (const {date, closes, stocks} of files) {
    const candles = stocks[raw.symbol], before = days[days.length - 1];
    if (!candles?.length || date <= before.date) continue;
    const old = between(before), high = Math.max(end, ...old.map(b => b[2])), low = Math.min(end, ...old.map(b => b[3]));
    const zones: Zone[] = [...(before.cpr_bottom === null ? [] : [[0, before.date, before.cpr_bottom, before.cpr_top] as Zone]), ...before.zones]
      .filter(([, , b, t]) => !(low <= t && high >= b)).map(([age, ...z]) => [age + 1, ...z] as Zone).filter(z => z[0] <= Oldest);
    const [bottom, pivot, top] = cprOf(high, low, end).map(six), width = six((top - bottom) / pivot * 100), start = seconds(date) + 33_300, last = candles[candles.length - 1];
    const own: Bar[] = candles.map(([slot, ...x]) => [start + slot * 300, ...x]);
    // No trade from 15:10 on: a candle at the last price to close positions with
    if (last[0] < 71 && candles.length >= Short) own.push([start + 71 * 300, last[4], last[4], last[4], last[4], 1]);
    const jump = (own[0][1] / old[old.length - 1][4] - 1) * 100, past = widths.slice(-Ranked), ranked = past.length === Ranked;
    if (Math.abs(jump) > 20) jumps.push([date, Math.round(jump * 10) / 10]);
    for (const b of own) { index.set(b[0], bars.length); bars.push(b); }
    days.push({date, cpr_bottom: bottom, pivot, cpr_top: top, width_pct: width, base: candles.length < Short ? 'Short session' : Math.abs(jump) > 20 ? 'Price jump above 20%' : 'Open',
      narrower: ranked ? past.filter(w => w < width).length / Ranked * 100 : null, wider: ranked ? past.filter(w => w > width).length / Ranked * 100 : null, zones, start: own[0][0], end: own[own.length - 1][0]});
    widths.push(width);
    end = closes[raw.symbol];
  }
  return {...raw, bars, index, days, jumps, barsOf: d => bars.slice(index.get(d.start), index.get(d.end)! + 1)};
}

interface Info { symbol: string; to: string; close: number; change: number | null; next: [number, number, number, number]; spark: number[]; added?: Added }
/** Brings a stock of the list up to the newest day there is a file for */
export function bringUp<T extends Info>(info: T, entries: DayEntry[]): T {
  const mine = entries.filter(e => e.date > info.to && e.stocks[info.symbol]), last = mine[mine.length - 1];
  if (!last) return info;
  const [, high, low, close] = last.stocks[info.symbol], before = mine[mine.length - 2]?.stocks[info.symbol][3] ?? info.close, [bottom, pivot, top] = cprOf(high, low, close);
  return {...info, to: last.date, close, change: (close / before - 1) * 100, next: [bottom, pivot, top, (top - bottom) / pivot * 100],
    spark: [...info.spark, ...mine.map(e => e.stocks[info.symbol][3])].slice(-info.spark.length), added: {close: info.close, files: mine.map(e => e.file), to: info.to}};
}
