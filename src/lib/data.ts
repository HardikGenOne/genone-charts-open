import {type Added, addDays, bringUp, type DayEntry, type DayFile} from './days';
import {ask, site} from './site';
import {type Bar, type Day, type RawStock, type Settings, unpack} from '@/engine/rules.js';

// The page only knows these addresses. Whether they lead to a folder on this Mac or to Cloudflare R2 is decided in server/.
const BASE = '/data/v1/';

export interface StockInfo {
  symbol: string; file: string; name: string; tick: number; from: string; to: string;
  close: number; change: number | null; next: [bottom: number, pivot: number, top: number, width: number]; spark: number[];
  /** Set when days after the stored files were added (src/lib/days.ts) */
  added?: Added;
}
export interface List {
  version: string; stocks: StockInfo[]; settings: Settings; strategies: Record<string, string>; defaults: Record<string, Settings>; cost: number;
}
export interface Stock extends RawStock { info: StockInfo; breaks: [time: number, dir: 1 | -1][]; breakAt: Map<number, 1 | -1>;
  /** Only with live candles added: the exchange's daily candle of each new day */
  daily?: Map<string, Bar> }

async function get(path: string) {
  const r = await ask(BASE + path);
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r;
}
const once = <T,>(make: () => Promise<T>) => { let p: Promise<T> | undefined; return () => (p ??= make().catch(e => { p = undefined; throw e; })); };

let list: List, entries: DayEntry[] = [];
/** The days added since the stored files. Without them the site works as before, up to the stored files' last day. */
async function newDays(): Promise<DayEntry[]> {
  if (site.guest) return [];
  try { const r = await ask(BASE + 'days.json'); return r.ok ? (await r.json()).days ?? [] : []; } catch (e) { console.warn('The newest days could not be read', e); return []; }
}
export const loadList = once(async () => {
  const [stored, added] = await Promise.all([get('list.json').then(r => r.json() as Promise<List>), newDays()]);
  const from = stored.stocks.reduce((a, s) => (s.to > a ? s.to : a), '');
  entries = added.filter(e => e.date > from);
  list = {...stored, stocks: stored.stocks.map(s => bringUp(s, entries))};
  return list;
});
/** The newest added day and which version of it, or nothing */
export const addedTo = () => entries[entries.length - 1]?.file ?? '';
/** The stock list. The app only starts once it has loaded. */
export const theList = () => list;
export const loadResults = once(async () => (await get('results.json')).json() as Promise<{counts: number[]; pct: string; long: string}>);

/** One table of figures: the newest period first, and null where a line has none */
export interface Table { periods: string[]; rows: [name: string, values: (number | null)[]][] }
export type Statements = Record<'years' | 'quarters' | 'income' | 'balance' | 'cash', Table | null>;
export interface Company {
  symbol: string; isin: string; fetched: string | null; about: string | null; sector: string | null;
  ratios: [name: string, own: string | null, sector: string | null][]; holdings: Table | null; rivals: string[];
  actions: {name: string; date: string | null; amount: number | null; ratio: string | null; details: string | null}[];
  consolidated: Statements | null; standalone: Statements | null;
}
/** A company's financials, from the price API. null if there are none. */
export async function loadFinancials(info: StockInfo): Promise<Company | null> {
  let r = await ask(`/api/financials/${encodeURIComponent(info.symbol)}`);
  // Until the price API has this address, the website's own copy
  if (!site.guest && (r.status === 404 || !r.headers.get('content-type')?.includes('json'))) r = await ask(`${BASE}financials/${info.file}.json`);
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`financials: ${r.status}`);
  return r.json();
}

/** Where a stock's candles are. A guest's are made up on the spot, also in the background workers, which know nothing but this address */
export const fileUrl = (s: StockInfo) => site.guest ? `demo:${s.symbol}@${s.to}` : `${location.origin}${BASE}5min/${s.file}.bin?v=${list.version}${s.added ? `#${new URLSearchParams({close: `${s.added.close}`, days: s.added.files.join()})}` : ''}`;
const read = new Map<string, Promise<DayFile>>();          // each day's file holds all stocks, so it is read once
function dayFile(url: string): Promise<DayFile> {
  let p = read.get(url);
  if (!p) { read.set(url, p = fetch(url).then(r => { if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.json(); })); p.catch(() => read.delete(url)); }
  return p;
}
export async function readStock(url: string): Promise<RawStock> {
  const demo = /^demo:(.+)@(.+)$/.exec(url);
  if (demo) return (await import('@/demo/market')).stockUpTo(demo[1], demo[2]);
  const r = await fetch(url);
  if (r.status === 401 && typeof location !== 'undefined' && typeof document !== 'undefined') location.reload();
  if (!r.ok || !r.body) throw new Error(`${url}: ${r.status}`);
  // The part after # is for here only: a browser keeps the large stored file, however many days are added to it
  const more = new URLSearchParams(new URL(url).hash.slice(1)), days = more.get('days')?.split(',') ?? [];
  const [buffer, files] = await Promise.all([new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(), Promise.all(days.map(d => dayFile(new URL(`${BASE}days/${d}.json?v=1`, url).href)))]);
  return files.length ? addDays(unpack(buffer), +more.get('close')!, files) : unpack(buffer);
}

const opened = new Map<string, Promise<Stock>>();          // the last few stocks, so going back is instant
export function loadStock(info: StockInfo): Promise<Stock> {
  let p = opened.get(info.symbol);
  opened.delete(info.symbol);
  p ??= (async () => {
    const raw = await readStock(fileUrl(info));
    const breaks = freshCloses(raw.days, raw.barsOf);
    return Object.assign(raw, {info, breaks, breakAt: new Map(breaks)});
  })();
  p.catch(() => opened.delete(info.symbol));
  opened.set(info.symbol, p);
  if (opened.size > 6) opened.delete(opened.keys().next().value!);
  return p;
}
/** Every fresh close outside the CPR, on these days */
export function freshCloses(days: Day[], barsOf: (d: Day) => Bar[]) {
  const out: [number, 1 | -1][] = [];
  for (const d of days) {
    if (d.cpr_top == null || d.cpr_bottom == null) continue;
    let before: number | null = null;
    for (const b of barsOf(d)) {
      before ??= b[1];
      if (b[4] > d.cpr_top && before <= d.cpr_top) out.push([b[0], 1]);
      else if (b[4] < d.cpr_bottom && before >= d.cpr_bottom) out.push([b[0], -1]);
      before = b[4];
    }
  }
  return out;
}

export const Frames = [[5, '5m'], [15, '15m'], [60, '1h'], [375, '1D']] as const;
export type Frame = (typeof Frames)[number][0];
/** Candles of a longer timeframe, and for each 5-minute candle the number of the one it is part of */
export function regroup(bars: Bar[], minutes: Frame): {bars: Bar[]; part: (i: number) => number} {
  if (minutes === 5) return {bars, part: i => i};
  const out: Bar[] = [], where = new Int32Array(bars.length);
  let key = -1;
  bars.forEach((b, i) => {
    const day = Math.floor(b[0] / 86400), k = day * 100 + Math.floor((Math.floor(b[0] % 86400 / 60) - 555) / minutes);
    if (k !== key) { key = k; out.push([...b]); }
    else { const x = out[out.length - 1]; x[2] = Math.max(x[2], b[2]); x[3] = Math.min(x[3], b[3]); x[4] = b[4]; x[5] += b[5]; }
    where[i] = out.length - 1;
  });
  return {bars: out, part: i => where[i]};
}

// ───── Search ─────
const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9&]+/g, ' ').trim(), squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const keys = new WeakMap<StockInfo, {words: string; code: string; flat: string}>();
const keyOf = (s: StockInfo) => { let k = keys.get(s); if (!k) keys.set(s, k = {words: ` ${words(s.name)} ${words(s.symbol)}`, code: squash(s.symbol), flat: squash(s.name)}); return k; };
/** Best matches first: exact code, start of the code, words of the name, then anywhere */
export function findStocks(text: string): StockInfo[] {
  const q = squash(text), parts = words(text).split(' ');
  if (!q) return list.stocks;
  const rank = (s: StockInfo) => { const k = keyOf(s); return k.code === q ? 0 : k.code.startsWith(q) ? 1 : parts.every(p => k.words.includes(' ' + p)) ? 2 : k.code.includes(q) || (q.length > 4 && k.flat.includes(q)) ? 3 : 9; };
  return list.stocks.map(s => [rank(s), s] as const).filter(x => x[0] < 9).sort((a, b) => a[0] - b[0]).map(x => x[1]);
}
export const stockOf = (symbol: string) => list.stocks.find(s => s.symbol === symbol);
