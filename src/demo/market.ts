// A made-up stock market for guests. Nothing in it comes from real prices: the companies are invented and every candle is a random walk.
// The same stock, day and minute always give the same price, so all parts of the page agree and nothing has to be kept.
import type {Bar, Day, RawStock, Zone} from '@/engine/rules.js';

const IST = 19_800, Start = Date.UTC(2025, 0, 1) / 86_400_000, Bars = 75, Tick = 0.05;
export const isOpenDay = (day: number) => (day + 4) % 7 % 6 !== 0;
export const dateOfDay = (day: number) => new Date(day * 86_400_000).toISOString().slice(0, 10), dayOfDate = (date: string) => Date.parse(date) / 86_400_000;

export const Companies: [symbol: string, name: string, sector: string, price: number, swing: number][] = [
  ['ZENBANK', 'Zenvora Bank', 'Banks', 1480, 1.1], ['KAVIBNK', 'Kaviraa Bank', 'Banks', 742, 1.3], ['LUMFIN', 'Lumora Finance', 'Finance', 5210, 1.6], ['OAKLIFE', 'Oakmira Life', 'Insurance', 618, 1.2], ['NIVCAP', 'Nivanta Capital', 'Finance', 1866, 1.8],
  ['BYTEVA', 'Byteva Systems', 'Software', 3340, 1.3], ['QUBITRA', 'Qubitra Technologies', 'Software', 1522, 1.5], ['CLOUDRA', 'Cloudrana Services', 'Software', 845, 1.7], ['NEXPIX', 'Nexpixel Labs', 'Software', 2265, 2.0], ['DATUMI', 'Datumira Analytics', 'Software', 412, 2.1],
  ['SOLVANA', 'Solvana Energy', 'Power', 356, 2.0], ['GRIDORA', 'Gridora Power', 'Power', 288, 1.3], ['AERWIND', 'Aerwinda Renewables', 'Power', 71, 2.4], ['PETROLA', 'Petrolanta Oil', 'Oil and gas', 1290, 1.4], ['GASTERA', 'Gasterra Pipelines', 'Oil and gas', 203, 1.4],
  ['FERROVA', 'Ferrovanta Steel', 'Metals', 958, 1.8], ['CUPRIX', 'Cuprixa Metals', 'Metals', 487, 2.0], ['ALUMIRA', 'Alumira Industries', 'Metals', 634, 1.9], ['MINERVO', 'Minervoda Mining', 'Metals', 176, 1.9], ['STONEXA', 'Stonexa Cement', 'Cement', 2480, 1.3],
  ['VELOCAR', 'Velocara Motors', 'Automobiles', 3015, 1.5], ['TORQON', 'Torqonia Auto', 'Automobiles', 8420, 1.4], ['AXLORA', 'Axlora Components', 'Auto parts', 560, 1.8], ['TYREVO', 'Tyrevona Rubber', 'Auto parts', 1135, 1.6], ['VOLTIQA', 'Voltiqa Mobility', 'Automobiles', 122, 2.6],
  ['MEDORA', 'Medoranta Pharma', 'Pharma', 1710, 1.3], ['CURIVA', 'Curivanta Labs', 'Pharma', 936, 1.6], ['HEALIX', 'Healixora Hospitals', 'Hospitals', 6240, 1.4], ['BIOLUM', 'Biolumina Sciences', 'Pharma', 388, 2.0],
  ['FRESHVA', 'Freshvana Foods', 'Consumer goods', 2390, 1.0], ['HOMERA', 'Homerana Products', 'Consumer goods', 548, 1.1], ['TEAVORA', 'Teavora Beverages', 'Consumer goods', 1078, 1.3], ['STYLORA', 'Stylorana Retail', 'Retail', 4125, 1.7], ['CARTIVA', 'Cartivanta Online', 'Retail', 264, 2.3],
  ['BUILDRA', 'Buildrana Infra', 'Construction', 3560, 1.4], ['URBANOA', 'Urbanoa Realty', 'Real estate', 815, 2.0], ['SHIPORA', 'Shiporana Ports', 'Transport', 1395, 1.6], ['SKYVENA', 'Skyvena Airlines', 'Transport', 4870, 1.7], ['TELVORA', 'Telvora Networks', 'Telecom', 1960, 1.2], ['INNORA', 'Innorana Hotels', 'Hotels', 742, 1.7],
];
const Rows = new Map(Companies.map(c => [c[0], c]));
/** Questions about a stock that isn't here get the first one's answers */
const rowOf = (symbol: string) => Rows.get(symbol) ?? Companies[0];

/** Random numbers that are always the same for the same words */
function dice(...of: (string | number)[]) {
  let a = 2166136261;
  for (const c of of.join('|')) a = Math.imul(a ^ c.charCodeAt(0), 16777619);
  const next = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  next();
  return {next, normal: () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next())};
}
const round = (x: number) => Math.round(Math.round(x / Tick) * Tick * 100) / 100;

interface Plan { day: number; open: number; close: number; /** Of the day's moves, in % */ swing: number; /** Volume against normal, and of the first candle */ busy: number; rush: number }
const plans = new Map<string, Plan[]>();
/** Where each day opens and closes, up to a day */
function planned(symbol: string, until: number): Plan[] {
  const [code, , , price, swing] = rowOf(symbol), all = plans.get(code) ?? [];
  plans.set(code, all);
  let last = all[all.length - 1], mood = 1;
  for (let day = (last?.day ?? Start - 1) + 1; day <= until; day++) {
    if (!isOpenDay(day)) continue;
    const d = dice(code, day), before = last?.close ?? price, age = day - Start, turn = dice(code).next() * 6;
    // Slow waves give each stock its own trends, and a light pull keeps it near them
    const home = Math.log(price) + 0.16 * Math.sin(age / 97 + turn) + 0.07 * Math.sin(age / 31 + turn * 2) + age * 0.00025;
    mood = 0.75 + 0.5 * (0.5 + 0.5 * Math.sin(age / 23 + turn * 3)) + 0.25 * d.next();
    const jump = d.next() < 0.035, own = swing * mood, gap = jump ? 2 + 3 * d.next() : d.normal() * own * 0.3, pull = (home - Math.log(before)) * 4;
    const open = round(before * (1 + gap / 100)), close = round(open * (1 + (d.normal() * own * 0.8 + pull) / 100));
    all.push(last = {day, open, close, swing: own, busy: Math.exp(d.normal() * 0.3) * (jump ? 2 : 1), rush: 0.7 + 0.8 * d.next()});
  }
  return !all.length || all.at(-1)!.day <= until ? all : all.filter(p => p.day <= until);
}
/** How lively each candle of a day is: most at the start, a little more at the end */
const lively = Array.from({length: Bars}, (_, i) => 1 + 1.7 * Math.exp(-i / 6) + 0.5 * Math.exp((i - Bars) / 8)), part = (() => { let n = 0; const sum = lively.reduce((a, x) => a + x * x, 0); return lively.map(x => (n += x * x) / sum); })(), usual = lively.reduce((a, x) => a + x * x, 0);
function barsOf(symbol: string, p: Plan): Bar[] {
  const d = dice(symbol, p.day, 'bars'), noise = lively.map(x => d.normal() * x * p.swing * 0.75 / Math.sqrt(usual)), total = noise.reduce((a, x) => a + x, 0), way = Math.log(p.close / p.open) * 100, shares = 2.4e7 / rowOf(symbol)[3];
  let at = 0, before = p.open;
  return lively.map((x, i) => {
    at += noise[i];
    const close = i === Bars - 1 ? p.close : round(p.open * Math.exp((at - part[i] * total + part[i] * way) / 100)), reach = x * p.swing * 0.38 / Math.sqrt(usual) / 100, open = before;
    before = close;
    return [p.day * 86_400 + 33_300 + i * 300, open, round(Math.max(open, close) * (1 + Math.abs(d.normal()) * reach)), round(Math.min(open, close) * (1 - Math.abs(d.normal()) * reach)), close,
      Math.max(1, Math.round(shares * x * p.busy * (i ? 1 : p.rush) * Math.exp(d.normal() * 0.4)))];
  });
}
const lastBars = new Map<string, Bar[]>();
/** All candles of one day. Those of the newest days are asked for again and again */
function dayBars(symbol: string, day: number): Bar[] {
  const key = `${symbol} ${day}`; let b = lastBars.get(key);
  if (!b) { const p = planned(symbol, day).at(-1); b = p?.day === day ? barsOf(rowOf(symbol)[0], p) : []; lastBars.set(key, b); if (lastBars.size > 400) lastBars.delete(lastBars.keys().next().value!); }
  return b;
}
/** The last day with trading before a day */
export function sessionBefore(day: number) { do day--; while (!isOpenDay(day)); return day; }

// ───── The clock ─────
/** How far a guest's clock is moved, so that the sample market is open. During most of the real session it is not moved at all */
export function shiftFor(real: number): number {
  const t = real + IST * 1000, minute = t % 86_400_000 / 60_000;
  let day = Math.floor(t / 86_400_000);
  if (isOpenDay(day) && minute >= 570 && minute < 840) return 0;
  while (!isOpenDay(day)) day--;
  return day * 86_400_000 + (630 + Math.floor(minute) % 120) * 60_000 + t % 60_000 - t;
}
/** Indian clock time in seconds, as the candles have it */
export const clockOf = (now: number) => Math.floor(now / 1000) + IST;

// ───── Live prices ─────
/** The price inside a candle: from its open to one end, to the other and to its close, with a little shaking. Every 2 seconds, but not each time */
function trade(symbol: string, b: Bar, t: number): {price: number; at: number} {
  let k = Math.floor((t - b[0]) / 2);
  while (k > 0 && dice(symbol, b[0], k).next() < 0.25) k--;
  const [, o, h, l, c] = b, d = dice(symbol, b[0], 'way'), up = d.next() < 0.5, x = k / 150, one = 0.15 + 0.3 * d.next(), two = 0.55 + 0.3 * d.next(), way: [number, number][] = [[0, o], [one, up ? h : l], [two, up ? l : h], [1, c]];
  const i = x < one ? 0 : x < two ? 1 : 2, [[x0, p0], [x1, p1]] = [way[i], way[i + 1]], shake = k ? (dice(symbol, b[0], k, 'shake').next() - 0.5) * (h - l) * 0.22 : 0;
  return {price: round(Math.max(l, Math.min(h, p0 + (p1 - p0) * (x - x0) / (x1 - x0) + shake))), at: b[0] + k * 2};
}
export type Status = 'waiting' | 'live' | 'closed';
export function statusAt(now: number): Status { const t = clockOf(now), m = t % 86_400 / 60; return !isOpenDay(Math.floor(t / 86_400)) || m >= 930 ? 'closed' : m < 555 ? 'waiting' : 'live'; }
/** The last trade up to now, as the live price API gives it */
export function quoteOf(symbol: string, now: number) {
  const t = clockOf(now), day = Math.floor(t / 86_400), bars = isOpenDay(day) && t % 86_400 >= 33_300 ? dayBars(symbol, day) : [], i = Math.floor((t % 86_400 - 33_300) / 300), b = bars[Math.min(i, Bars - 1)];
  const last = b ? (i >= Bars ? {price: b[4], at: b[0] + 299} : trade(rowOf(symbol)[0], b, t)) : null;
  return {symbol, ltp: last?.price ?? null, last_trade_timestamp: last && new Date((last.at - IST) * 1000).toISOString(), stale: false};
}
export interface DemoCandle { timestamp: string; session_date: string; open: number; high: number; low: number; close: number; volume: number; complete: boolean }
/** Candles from one date up to another, as far as the clock has come. The last one is still forming */
export function candlesOf(symbol: string, minutes: number, from: string, to: string, now: number): DemoCandle[] {
  const t = clockOf(now), out: DemoCandle[] = [];
  for (let day = Math.max(Start, dayOfDate(from)); day < dayOfDate(to) && day <= Math.floor(t / 86_400); day++) {
    if (!isOpenDay(day)) continue;
    const bars = dayBars(symbol, day).filter(b => b[0] <= t).map((b): Bar => {
      if (b[0] + 300 <= t) return b;
      const seen = Array.from({length: Math.floor((t - b[0]) / 2) + 1}, (_, k) => trade(rowOf(symbol)[0], b, b[0] + k * 2).price);
      return [b[0], b[1], Math.max(...seen), Math.min(...seen), seen[seen.length - 1], Math.ceil(b[5] * (t - b[0] + 1) / 300)];
    });
    for (let i = 0; i < bars.length; i += Math.ceil(minutes / 5)) {
      const g = bars.slice(i, i + Math.ceil(minutes / 5)), start = g[0][0], end = Math.min(start + minutes * 60, day * 86_400 + 55_800);
      out.push({timestamp: new Date(((minutes >= 375 ? day * 86_400 : start) - IST) * 1000).toISOString(), session_date: dateOfDay(day), open: g[0][1], high: Math.max(...g.map(b => b[2])), low: Math.min(...g.map(b => b[3])), close: g[g.length - 1][4], volume: g.reduce((a, b) => a + b[5], 0), complete: end <= t});
    }
  }
  return out;
}

// ───── What the stored files hold ─────
function cprOf(bars: Bar[]) { const h = Math.max(...bars.map(b => b[2])), l = Math.min(...bars.map(b => b[3])), c = bars[bars.length - 1][4], pivot = (h + l + c) / 3, middle = (h + l) / 2, other = 2 * pivot - middle; return {h, l, bottom: Math.min(other, middle), pivot, top: Math.max(other, middle)}; }
/** A stock with all its days up to a date. The days carry the same facts as those of the stored files */
export function stockUpTo(symbol: string, date: string, only?: (day: number) => boolean): RawStock {
  const bars: Bar[] = [], days: Day[] = [], widths: number[] = [];
  let before: ReturnType<typeof cprOf> | null = null, zones: Zone[] = [];
  for (const p of planned(symbol, dayOfDate(date))) {
    if (only && !only(p.day)) continue;
    const own = barsOf(symbol, p), name = dateOfDay(p.day), width = before && (before.top - before.bottom) / before.pivot * 100, past = widths.slice(-20), share = (f: (w: number) => boolean) => (width !== null && past.length === 20 ? past.filter(f).length * 5 : null), today = cprOf(own);
    days.push({date: name, cpr_bottom: before?.bottom ?? null, pivot: before?.pivot ?? null, cpr_top: before?.top ?? null, width_pct: width, base: before ? 'Open' : 'No previous day', narrower: share(w => w < width!), wider: share(w => w > width!), zones: zones.map(z => [...z]), start: own[0][0], end: own[own.length - 1][0]});
    if (before) { widths.push(width!); zones.unshift([0, name, before.bottom, before.top]); }
    zones = zones.flatMap(([age, d, b, t]): Zone[] => (today.l <= t && today.h >= b) || age + 1 > 20 ? [] : [[age + 1, d, b, t]]);
    for (const b of own) bars.push(b);
    before = today;
  }
  const index = new Map(bars.map((b, i) => [b[0], i]));
  return {symbol, tick: Tick, jumps: [], bars, days, index, barsOf: d => bars.slice(index.get(d.start), index.get(d.end)! + 1)};
}
export function infoOf([symbol, name]: (typeof Companies)[number], date: string) {
  const plan = planned(symbol, dayOfDate(date)), {bottom, pivot, top} = cprOf(dayBars(symbol, dayOfDate(date))), spark = plan.slice(-40).map(p => p.close), close = spark[spark.length - 1];
  return {symbol, file: symbol, name, tick: Tick, from: dateOfDay(plan[0].day), to: date, close, change: (close / spark[spark.length - 2] - 1) * 100, next: [bottom, pivot, top, (top - bottom) / pivot * 100] as [number, number, number, number], spark};
}
