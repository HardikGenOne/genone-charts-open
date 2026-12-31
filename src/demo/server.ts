// Answers a guest's page the way the real server answers the owner's, from the made-up market. All of it runs in the guest's own browser:
// nothing here can ask for real data. The alerts are watched by the real alerts engine, with a memory instead of its database.
import {type Filters, runOn, type Settings} from '@/engine/rules.js';
import {now, site} from '@/lib/site';
import {answerAlerts} from '../../server/alerts/api';
import type {Event, Store} from '../../server/alerts/db';
import {Engine} from '../../server/alerts/engine';
import type {Alert} from '../../server/alerts/rules';
import {financialsOf} from './financials';
import {candlesOf, clockOf, Companies, dateOfDay, infoOf, quoteOf, sessionBefore, shiftFor, statusAt, stockUpTo} from './market';

const json = (body: unknown, status = 200) => Response.json(body, {status});
/** The day the stored files end on: the last one before today */
const storedTo = () => dateOfDay(sessionBefore(Math.floor(clockOf(now()) / 86_400)));
const once = <T,>(make: () => T) => { let made: T | undefined; return () => (made ??= make()); }, rest = () => new Promise(r => setTimeout(r));

const settings: Settings = {minWidth: 0.1, maxWidth: 0.8, buffer: 0.1, target: 2, maxTrades: 2, lastEntry: '13:00', squareOff: '15:10'}, day = {maxTrades: 2, lastEntry: '13:00'};
const defaults: Record<string, Settings> = {pullback: {hold: 3, target: 0, ...day}, breakout: {share: 30, buffer: 0.1, minStop: 0.5, target: 0, ...day}, fade: {share: 30, buffer: 0.1, ...day}, virgin: {lookback: 5, buffer: 0.1, minStop: 0.5, target: 2, ...day}};
const none: Filters = {side: 'both', trend: {on: false, minutes: 120, length: 21}, rsi: {on: false, length: 14, low: 30, high: 70}};
const list = once(() => { const to = storedTo(); return {version: to, stocks: Companies.map(c => infoOf(c, to)).sort((a, b) => a.symbol.localeCompare(b.symbol)), settings, strategies: {}, defaults, cost: 0.1}; });
/** The full runs are really calculated, with the same rules as the owner's. A pause after each stock keeps the page smooth */
const results = once(async () => {
  const counts: number[] = [], pct: number[] = [], long: number[] = [], text = (b: ArrayBuffer) => { let s = ''; for (const x of new Uint8Array(b)) s += String.fromCharCode(x); return btoa(s); };
  for (const {symbol, to} of list().stocks) {
    const {trades} = runOn(stockUpTo(symbol, to), 'retest', settings, none);
    counts.push(trades.length);
    for (const t of trades) { pct.push(t.points / t.entry * 100); long.push(+(t.side === 'Long')); }
    await rest();
  }
  return {counts, pct: text(Float32Array.from(pct).buffer), long: text(Uint8Array.from(long).buffer)};
});

// ───── Alerts ─────
const Place = 'guest-alerts';
function memory(): Store {
  let alerts: Alert[] = [], events: Event[] = [], id = 1;
  const settings = new Map<string, string>(), save = () => { try { localStorage.setItem(Place, JSON.stringify({alerts, events: events.slice(-50), id})); } catch { /* then they last until the page is closed */ } };
  try {
    const old = JSON.parse(localStorage.getItem(Place) ?? 'null'), date = (x: string | null) => (x ? new Date(x) : null);
    // The clock can be earlier than at the last visit, and an alert must not wait for that moment to come again
    if (old) { alerts = old.alerts.map((a: Alert) => ({...a, created: new Date(a.created), expires: date(a.expires as never), since: new Date(Math.min(now(), +new Date(a.since)))})); events = old.events.map((e: Event) => ({...e, at: new Date(e.at), created: new Date(e.created)})); id = old.id; }
  } catch { alerts = []; events = []; }
  const put = (a: Alert) => { alerts = alerts.map(x => (x.id === a.id ? {...a} : x)); save(); };
  const own = {
    setUp: async () => {}, alerts: async () => alerts.map(a => ({...a})), events: async () => [...events], unsent: async () => [],
    add: async (a: Omit<Alert, 'id' | 'status' | 'armed' | 'created'>) => { const n: Alert = {...a, id: id++, status: 'active', armed: true, created: new Date(now())}; alerts = [...alerts, n]; save(); return {...n}; },
    save: async (a: Alert) => put(a), remove: async (n: number) => { alerts = alerts.filter(a => a.id !== n); save(); },
    ready: async (n: number, since: Date) => { const a = alerts.find(x => x.id === n); if (a) put({...a, armed: true, since}); },
    hit: async (a: Alert, h: {price: number; at: Date; late: boolean; level?: number}, what: string, note: string) => {
      put({...a, armed: a.minutes !== null && a.repeat === 'every', since: a.minutes === null ? a.since : h.at, status: a.repeat === 'once' ? 'done' : a.status});
      const e: Event = {id: id++, alert: a.id, symbol: a.symbol, level: a.level, direction: a.direction, note, what, price: h.price, at: h.at, late: h.late, sent: null, created: new Date(now())};
      events = [...events, e]; save(); return e;
    },
    sent: async () => {}, setting: async (k: string) => settings.get(k) ?? null, set: async (k: string, v: string | null) => { if (v === null) settings.delete(k); else settings.set(k, v); },
  };
  return own as unknown as Store;
}
const engine = once(async () => {
  const e = new Engine({store: memory(), market: () => ({url: 'https://demo.invalid', token: 'demo'}), now, where: 'online', ask: async url => { const u = new URL(url); return market(u.pathname.replace(/^\/v1\/stocks\/([^/]+)\/candles$/, '/api/candles/$1').replace('/v1/quotes', '/api/market/quotes'), u.searchParams); }});
  await e.load();
  void e.run();
  return e;
});

function market(path: string, query: URLSearchParams): Response {
  const time = now();
  if (path === '/api/market/quotes') { const symbols = query.get('symbols')?.split(',') ?? Companies.map(c => c[0]); return json({status: statusAt(time), quotes: symbols.filter(s => Companies.some(c => c[0] === s)).map(s => quoteOf(s, time))}); }
  const minutes = {'1m': 5, '5m': 5, '15m': 15, '1h': 60, '1d': 375}[query.get('interval') ?? ''], symbol = decodeURIComponent(path.slice('/api/candles/'.length));
  return minutes ? json({candles: candlesOf(symbol, minutes, query.get('from') ?? '', query.get('to') ?? '', time), next_cursor: null}) : json({error: 'interval is needed'}, 400);
}
/** The same addresses as on the real server */
export async function answer(path: string, init?: RequestInit): Promise<Response> {
  const url = new URL(path, 'https://demo.invalid'), at = url.pathname;
  if (at === '/data/v1/list.json') return json(list());
  if (at === '/data/v1/results.json') return json(await results());
  if (at.startsWith('/api/financials/')) { const c = financialsOf(decodeURIComponent(at.slice(16)), storedTo()); return c ? json(c) : json({error: 'Not found'}, 404); }
  if (at.startsWith('/api/alerts')) return answerAlerts(new Request(url, init), await engine());
  if (at.startsWith('/api/candles/') || at === '/api/market/quotes') return market(at, url.searchParams);
  return json({error: 'Not found'}, 404);
}

/** Sets the clock, and starts again with a new one when the sample day is over */
export function open() {
  site.shift = shiftFor(Date.now());
  const day = Math.floor(clockOf(now()) / 86_400), over = () => statusAt(now()) !== 'live' || Math.floor(clockOf(now()) / 86_400) !== day;
  const look = () => { if (document.visibilityState === 'visible' && over() && !document.querySelector('[role=dialog]')) location.reload(); };
  setInterval(look, 15_000);
  document.addEventListener('visibilitychange', look);
}
