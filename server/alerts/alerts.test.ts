import {expect, test} from 'bun:test';
import {PGlite} from '@electric-sql/pglite';
import {PGLiteSocketServer} from '@electric-sql/pglite-socket';
import {serveAlerts} from '../alerts';
import {answerAlerts} from './api';
import {folder, postgres, Store} from './db';
import {Engine} from './engine';
import {type Calendar, lineAt, type Shape} from './lines';
import {closed, cpr, crossings, type Candle} from './signals';
import {fill, phrase} from './words';
import {rsiOf} from '../../src/engine/rules.js';
import {type Alert, marketHours, onMinutes, onPrice} from './rules';

const T = (clock: string, day = '2026-12-30') => new Date(`${day}T${clock}+05:30`), alert = (o: Partial<Alert> = {}): Alert => ({id: 1, kind: 'price', minutes: null, length: null, line: null, shape: null, expires: null, symbol: 'SBIN', level: 100, direction: 'above', repeat: 'once', note: '', status: 'active', armed: true, since: T('10:00:00'), created: T('10:00:00'), ...o});

test('rules: goes off at the level, not before it, and not for an old trade', () => {
  const at = T('10:01:00');
  expect([99.99, 100, 101, 0, NaN].map(p => onPrice(alert(), p, at))).toEqual([null, 'hit', 'hit', null, null]);
  expect([100.01, 100, 98].map(p => onPrice(alert({direction: 'below'}), p, at))).toEqual([null, 'hit', 'hit']);
  expect(onPrice(alert(), 101, T('10:00:00'))).toBe(null);
  expect(onPrice(alert({status: 'paused'}), 101, at)).toBe(null);
  // Going off again needs a move back of 0.2%
  expect([101, 99.9, 99.8].map(p => onPrice(alert({repeat: 'every', armed: false}), p, at))).toEqual([null, null, 'ready']);
});
test('rules: a pause is read from candles that began after the alert was ready', () => {
  const c = (clock: string, high: number, low = 90) => ({timestamp: T(clock).toISOString(), high, low});
  expect(onMinutes(alert({since: T('10:00:30')}), [c('10:00:00', 120), c('10:01:00', 99)])).toBe(null);
  expect(onMinutes(alert(), [c('10:00:00', 99), c('10:01:00', 100), c('10:02:00', 105)])).toEqual({price: 100, at: T('10:01:00'), late: true});
  expect([T('08:59:59'), T('09:00:00'), T('15:44:59'), T('15:45:00'), T('11:00:00', '2026-12-27')].map(d => marketHours(+d))).toEqual([false, true, true, false, false]);
});

/** An engine with a clock, prices and a Telegram of its own */
async function world(db = folder()) {
  const w = {now: +T('10:00:00'), status: 'live', prices: {SBIN: 95, 'M&M': 3000} as Record<string, number>, candles: [] as object[], five: null as Candle[] | null, daily: [] as Candle[], hours: [] as string[], down: false, sent: [] as string[], telegram: 200, updates: [] as object[], asked: [] as string[]}, store = new Store(await db);
  const ask = async (url: string, init?: RequestInit) => {
    if (url.startsWith('https://api.telegram.org/botBOT/')) {
      const body = JSON.parse(init!.body as string);
      if (url.endsWith('getMe')) return Response.json({ok: true, result: {username: 'my_bot'}});
      if (url.endsWith('getUpdates')) return Response.json({ok: true, result: body.offset ? [] : w.updates});
      if (w.telegram !== 200) return Response.json({ok: false}, {status: w.telegram});
      w.sent.push(`${body.chat_id}: ${body.text}`); return Response.json({ok: true, result: {}});
    }
    w.asked.push(url);
    if (w.down) throw new Error('down');
    if (url.includes('interval=1d')) return Response.json({candles: w.daily, next_cursor: null});
    if (url.includes('interval=1h')) return Response.json({candles: w.hours.map(session_date => ({session_date})), next_cursor: null});
    if (url.includes('interval=5m') && w.five) { const q = new URL(url).searchParams; return Response.json({candles: w.five.filter(c => c.session_date >= q.get('from')! && c.session_date < q.get('to')!), next_cursor: null}); }
    if (url.includes('/candles')) return Response.json({candles: w.candles, next_cursor: null});
    const symbols = new URL(url).searchParams.get('symbols')?.split(',') ?? Object.keys(w.prices);
    if (symbols.some(s => !(s in w.prices))) return new Response('', {status: 404});
    return Response.json({status: w.status, quotes: symbols.map(s => ({symbol: s, ltp: w.prices[s], last_trade_timestamp: new Date(w.now).toISOString(), stale: false}))});
  };
  const make = async () => { const e = new Engine({store, market: () => ({url: 'https://market.test', token: 'M'}), botToken: () => 'BOT', ask, now: () => w.now, where: 'mac'}); await e.load(); return e; };
  await store.setUp(); await store.set('telegram-chat', '7');
  const go = async (e: Engine, seconds = 2) => { w.now += seconds * 1000; await e.learn(); await e.step(); await e.fill(); await e.study(); await e.send(); };
  return {w, store, make, go};
}
test('engine: one message for "once", and again only after a move back for "every"', async () => {
  const {w, store, make, go} = await world(), e = await make();
  await e.add({symbol: 'SBIN', level: 100, direction: 'above', note: 'breakout'});
  await e.add({symbol: 'M&M', level: 2990, direction: 'below', repeat: 'every'});
  await go(e); expect(w.sent).toEqual([]);
  w.prices.SBIN = 100.5; await go(e); await go(e);
  expect(w.sent).toEqual(['7: 🔔 SBIN rose to ₹100.00\nPrice ₹100.50 at 10:00:04\nbreakout']);
  for (const p of [2990, 2995, 2989, 2996, 2980]) { w.prices['M&M'] = p; await go(e); }
  expect(w.sent.length).toBe(3);
  expect((await store.alerts()).map(a => [a.symbol, a.status, a.armed])).toEqual([['SBIN', 'done', false], ['M&M', 'active', false]]);
  expect((await store.events(9)).every(x => x.sent instanceof Date)).toBe(true);
  // Set again: watched anew, and refused while the price is already there
  await expect(e.change(1, {active: true})).rejects.toThrow('already at');
  w.prices.SBIN = 98; await e.change(1, {active: true}); w.prices.SBIN = 101; await go(e);
  expect(w.sent.length).toBe(4);
});
test('engine: what was missed while it was off is found, once, and marked late', async () => {
  const {w, make, go} = await world(), e = await make();
  await e.add({symbol: 'SBIN', level: 100, direction: 'above'}); await go(e, 70); e.stop();
  w.now = +T('11:00:00'); const f = await make();
  w.candles = [{timestamp: T('10:00:00').toISOString(), high: 200, low: 90}, {timestamp: T('10:30:00').toISOString(), high: 103, low: 95}];
  await go(f); expect(w.sent).toEqual([]);
  w.now += 90_000; await f.step(); await f.fill(); await f.send(); await go(f);
  expect(w.sent).toEqual(['7: 🔔 SBIN rose to ₹100.00\nIt happened at about 10:30, while alerts were interrupted. This message is late.']);
  // The restarted engine reads the first minute again only if the alert was already ready in it: here it was created at its start
  expect(f.events[0].late).toBe(true);
});
test('engine: failures', async () => {
  const {w, store, make, go} = await world(), e = await make(), real = console.error; console.error = () => {};
  try {
    await e.add({symbol: 'SBIN', level: 100, direction: 'above'}); await go(e);
    // Telegram down: tried again until it works
    w.telegram = 500; w.prices.SBIN = 100; await go(e); expect(w.sent).toEqual([]); expect((await store.unsent()).length).toBe(1);
    w.telegram = 200; await go(e, 10); expect(w.sent.length).toBe(1); expect((await store.unsent()).length).toBe(0);
    // Prices stop: said once, and again when back. Not while the market is closed
    await e.add({symbol: 'SBIN', level: 200, direction: 'above'}); await go(e);
    w.down = true; for (let i = 0; i < 10; i++) await go(e, 30);
    expect(w.sent.length).toBe(2); expect(w.sent[1]).toContain('Live prices stopped at about 10:00');
    w.down = false; await go(e); expect(w.sent[2]).toContain('back');
    w.status = 'closed'; w.prices.SBIN = 300; for (let i = 0; i < 10; i++) await go(e, 30); expect(w.sent.length).toBe(3);
    // A stock that left the market does not silence the others
    w.status = 'live'; w.prices.SBIN = 150; await e.add({symbol: 'M&M', level: 3100, direction: 'above'}); delete w.prices['M&M']; w.prices.SBIN = 201; await go(e);
    expect(w.sent.length).toBe(4);
    // The database is gone: the message still comes, once
    const g = await make(); w.prices['M&M'] = 3000; await go(g); store.hit = async () => { throw new Error('gone'); }; w.prices['M&M'] = 3101; await go(g); await go(g); g.stop();
    expect(w.sent.length).toBe(5);
  } finally { console.error = real; }
});
test('engine: two copies running during a deployment send one message', async () => {
  const {w, make, go} = await world(), a = await make(); await a.add({symbol: 'SBIN', level: 100, direction: 'above'}); const b = await make();
  w.prices.SBIN = 100; await Promise.all([go(a), go(b)]);
  expect(w.sent.length).toBe(1);
});
test('engine: a phone is connected only by its own code', async () => {
  const {w, make} = await world(), e = await make(); await e.disconnect();
  const {link} = await e.connect(), code = link.split('start=')[1], from = (text: string, id: number) => ({update_id: id, message: {text, chat: {id, type: 'private'}, from: {first_name: 'P' + id}}});
  expect(link).toStartWith('https://t.me/my_bot?start=');
  w.updates = [from('/start', 1), from('/start wrong', 2), from(`/start ${code}`, 3)];
  await Bun.sleep(2300);
  expect((await e.view()).telegram).toEqual({ready: true, connected: true, who: 'P3'}); expect(w.sent[0]).toStartWith('3: ✅');
  e.stop();
});
test('api: checks what it is given, and never shows a token', async () => {
  const {make} = await world(), e = await make(), ask = async (method: string, path: string, body?: unknown) => { const r = await answerAlerts(new Request('http://x' + path, {method, body: typeof body === 'string' ? body : body ? JSON.stringify(body) : undefined}), e); return [r.status, await r.json()] as [number, any]; };
  const good = {symbol: 'SBIN', level: 100, direction: 'above'};
  for (const [b, why] of [[{...good, level: 'x'}, 'number'], [{...good, level: -1}, 'number'], [{...good, symbol: 'a b'}, 'stock'], [{...good, symbol: 'NOPE'}, 'no live prices'], [{...good, direction: 'up'}, 'rise or fall'], [{...good, level: 90}, 'already'], [{...good, note: 'x'.repeat(501)}, 'message'], [{...good, kind: 'macd'}, 'about'], [{...good, kind: 'rsi', minutes: 5, length: 14}, 'RSI value'], [{...good, kind: 'rsi', level: 60, minutes: 7, length: 14}, 'timeframe'], [{...good, kind: 'sma', minutes: 5, length: 1.5}, 'SMA length'], [{...good, kind: 'cpr', minutes: 5}, 'line'], [{...good, kind: 'cpr', line: 'top', minutes: 375}, 'timeframe'], [{...good, expires: '2020-01-01'}, 'future'], ['[', 'JSON'], ['null', 'JSON']] as const) { const [s, a] = await ask('POST', '/api/alerts', b); expect(s).toBeGreaterThanOrEqual(400); expect(a.error).toContain(why); }
  expect((await ask('POST', '/api/alerts', good))[0]).toBe(201);
  expect((await ask('POST', '/api/alerts', good))[0]).toBe(409);
  expect((await ask('PATCH', '/api/alerts/1', {level: 105}))[1].level).toBe(105);
  expect((await ask('PATCH', '/api/alerts/1', {active: false}))[1].status).toBe('paused');
  expect((await ask('PATCH', '/api/alerts/1', {note: 'x'}))[1].status).toBe('paused');
  expect((await ask('PATCH', '/api/alerts/9', {}))[0]).toBe(404);
  const [, view] = await ask('GET', '/api/alerts'); expect(view.alerts.length).toBe(1); expect(JSON.stringify(view)).not.toContain('BOT');
  expect((await ask('DELETE', '/api/alerts/1'))[0]).toBe(200); expect((await ask('GET', '/api/alerts'))[1].alerts).toEqual([]);
});
test('website server: passes on with the token, and not for another website', async () => {
  const asked: any[] = [], go = (method: string, path: string, h: Record<string, string> = {}, to: any = {url: 'https://alerts.test', token: 'SECRET'}) => serveAlerts(new Request('https://site.test' + path, {method, headers: h, body: method === 'POST' ? '{}' : undefined}), to, async (u, i) => { asked.push([u, i]); return Response.json({ok: 1}); });
  const json = {'content-type': 'application/json'};
  expect((await go('POST', '/api/alerts', {...json, origin: 'https://site.test'})).status).toBe(200);
  expect([asked[0][0], asked[0][1].headers.authorization]).toEqual(['https://alerts.test/alerts', 'Bearer SECRET']);
  for (const r of [go('POST', '/api/alerts', {...json, origin: 'https://evil.test'}), go('POST', '/api/alerts', {'content-type': 'text/plain'}), go('DELETE', '/api/alerts/1', {'sec-fetch-site': 'cross-site'}), go('GET', '/api/alerts/../health'), go('GET', '/api/alerts', {}, {}), go('GET', '/api/alerts', {}, {url: 'http://alerts.test', token: 'x'})]) expect((await r).status).toBeGreaterThanOrEqual(400);
  expect(asked.length).toBe(1);
});
test('the same queries work through a real Postgres connection', async () => {
  const lite = await PGlite.create(), server = new PGLiteSocketServer({db: lite, port: 4699, host: '127.0.0.1', maxConnections: 4}); await server.start();
  const db = await postgres('postgres://postgres:postgres@127.0.0.1:4699/postgres?sslmode=disable');
  try {
    const {w, store, make, go} = await world(Promise.resolve(db)), e = await make();
    await e.add({symbol: 'SBIN', level: 100.05, direction: 'above', note: "it's"}); await go(e, 70); w.prices.SBIN = 101; await go(e);
    const [a] = await store.alerts(), [x] = await store.events(5);
    expect([a.level, a.status, a.armed, a.since instanceof Date, x.note, x.price, x.at, x.sent instanceof Date]).toEqual([100.05, 'done', false, true, "it's", 101, new Date(w.now), true]);
    expect(await store.setting('checked')).toBeTruthy();
  } finally { await db.close(); await server.stop(); await lite.close(); }
});

/** 5-minute candles from 09:15 of a day, from their closes. Each opens at the close before it */
const five = (day: string, closes: number[], open = closes[0]): Candle[] => closes.map((close, i) => { const o = i ? closes[i - 1] : open; return {timestamp: new Date(+T('09:15:00', day) + i * 300_000).toISOString(), session_date: day, open: o, high: Math.max(o, close), low: Math.min(o, close), close, volume: 1, complete: false}; });
const ist = (clock: string, day?: string) => +T(clock, day) / 1000 + 19_800, clocks = (hits: {at: Date}[]) => hits.map(h => new Date(+h.at + 19_800_000).toISOString().slice(11, 16));
test('candles: longer ones start at 09:15, and count only once they are over', () => {
  const c = five('2026-12-30', [1, 2, 3, 4, 5, 6, 7]);
  expect(closed(c, [], 15, ist('09:44:59')).map(x => x.bar[4])).toEqual([3]);
  expect(closed(c, [], 15, ist('09:45:00')).map(x => x.bar.slice(1, 5))).toEqual([[1, 3, 1, 3], [3, 6, 3, 6]]);
  // The last hour of the day is only a quarter of an hour, and ends at 15:30
  const day = five('2026-12-29', Array.from({length: 75}, (_, i) => i));
  expect(closed(day, [], 60, ist('15:30:00', '2026-12-29')).length).toBe(7);
  expect(closed(day, [], 375, ist('15:29:59', '2026-12-29')).length).toBe(0);
  expect(closed(day, [{...day[0], close: 99, complete: true}], 375, ist('15:30:00', '2026-12-29')).map(x => x.bar[4])).toEqual([99]);
});
test('technical: a crossing at the close, once per crossing, only after the alert was ready', () => {
  const c = five('2026-12-30', [98, 101, 102, 99, 100, 100.5, 103]), a = alert({kind: 'price', minutes: 5, since: T('09:15:00')}), now = ist('10:00:00');
  expect(clocks(crossings(a, c, [], now))).toEqual(['09:25', '09:45']);
  expect(clocks(crossings({...a, direction: 'below'}, c, [], now))).toEqual(['09:35']);
  expect(clocks(crossings({...a, since: T('09:25:00')}, c, [], now))).toEqual(['09:45']);
  expect(clocks(crossings({...a, since: T('09:25:00')}, c, [], ist('09:44:59')))).toEqual([]);
});
test('technical: RSI and SMA are the chart’s own values', () => {
  const closes = Array.from({length: 75}, (_, i) => 100 + Math.sin(i / 4) * 5 + i / 30), c = [...five('2026-12-29', closes), ...five('2026-12-30', closes.slice(0, 9))], bars = closed(c, [], 5, Infinity).map(x => x.bar), rsi = rsiOf(bars, 14), since = T('09:15:00', '2026-12-29');
  const want = bars.filter((b, i) => i && rsi.get(b[0])! > 60 && rsi.get(bars[i - 1][0])! <= 60).map(b => b[0] + 300);
  expect(want.length).toBeGreaterThan(2);
  expect(crossings(alert({kind: 'rsi', level: 60, length: 14, minutes: 5, since}), c, [], Infinity).map(h => +h.at / 1000 + 19_800)).toEqual(want);
  const mean = (i: number) => bars.slice(i - 9, i + 1).reduce((n, b) => n + b[4], 0) / 10;
  expect(crossings(alert({kind: 'sma', level: 0, length: 10, minutes: 5, direction: 'below', since}), c, [], Infinity).map(h => +h.at / 1000 + 19_800)).toEqual(bars.filter((b, i) => i > 9 && b[4] < mean(i) && bars[i - 1][4] >= mean(i - 1)).map(b => b[0] + 300));
});
test('technical: the CPR comes from the day before, with the exchange’s close where there is one', () => {
  const before = five('2026-12-29', [90, 110, 100]), daily = [{...before[0], open: 90, high: 110, low: 90, close: 106, complete: true}];
  // 100, 100, 100 without the exchange's close; 100, 102, 104 with it
  expect(cpr(110, 90, 106)).toEqual({bottom: 100, pivot: 102, top: 104});
  const today = five('2026-12-30', [101, 103, 105, 99], 101), a = (line: 'top' | 'bottom' | 'pivot', o: Partial<Alert> = {}) => alert({kind: 'cpr', level: 0, line, minutes: 5, since: T('09:00:00'), ...o}), c = [...before, ...today];
  expect(clocks(crossings(a('top'), c, daily, Infinity))).toEqual(['09:30']);
  expect(clocks(crossings(a('pivot'), c, daily, Infinity))).toEqual(['09:25']);
  expect(clocks(crossings(a('bottom', {direction: 'below'}), c, daily, Infinity))).toEqual(['09:35']);
  expect(clocks(crossings(a('top'), c, [], Infinity))).toEqual([]);      // opened above it already
  // A gap over the line at the open is not a crossing
  expect(clocks(crossings(a('top'), [...before, ...five('2026-12-30', [106, 107], 105)], daily, Infinity))).toEqual([]);
});
test('engine: technical alerts, own messages, every time, and after a restart', async () => {
  const {w, store, make, go} = await world(), e = await make(), up = [98, 98, 98, 98, 98, 98, 98, 98, 98];
  w.five = five('2026-12-30', [...up, 99]);                                   // the last one began at 10:00
  await e.add({symbol: 'SBIN', kind: 'price', level: 100, direction: 'above', minutes: 5, repeat: 'every', note: '{stock} broke out at {price}, {time}'});
  await go(e, 60); w.five = five('2026-12-30', [...up, 101]); await go(e, 60); expect(w.sent).toEqual([]);      // over the level, but the candle is not over
  w.now = +T('10:05:10'); await go(e, 0); expect(w.sent).toEqual([]);         // the last trades may be missing
  w.now = +T('10:05:20'); await go(e, 0);
  expect(w.sent).toEqual(['7: 🔔 SBIN closed above ₹100.00 on 5m\nPrice ₹101.00 at 10:05:00\nSBIN broke out at 101.00, 10:05']);
  await go(e, 30); await go(e, 300); expect(w.sent.length).toBe(1);
  // Off for half an hour: one late message, and not again
  e.stop(); w.now = +T('10:40:30'); w.five = five('2026-12-30', [...up, 101, 99, 102, 99, 99, 99, 99, 99]); const f = await make(); await go(f, 0); await go(f, 60);
  expect(w.sent.length).toBe(2); expect(w.sent[1]).toContain('about 10:15');
  expect((await store.alerts())[0]).toMatchObject({status: 'active', armed: true, since: T('10:15:00')}); f.stop();
  const g = await make(); w.now += 60_000; await go(g, 0); expect(w.sent.length).toBe(2); g.stop();
});
test('engine: an alert ends on its last day, and can be set again', async () => {
  const {w, make, go} = await world(), e = await make();
  await e.add({symbol: 'SBIN', level: 100, direction: 'above', expires: T('10:30:00').toISOString()}); w.now = +T('10:31:00'); w.prices.SBIN = 101; await go(e); expect(w.sent).toEqual([]);
  w.prices.SBIN = 99; const a = await e.change(1, {active: true}); expect(a!.expires).toBe(null); w.prices.SBIN = 101; await go(e, 5); expect(w.sent.length).toBe(1);
});
test('words', () => {
  expect([phrase(alert()), phrase(alert({kind: 'rsi', level: 30, direction: 'below', minutes: 15, length: 14})), phrase(alert({kind: 'cpr', line: 'top', minutes: 5}), true), phrase(alert({kind: 'sma', length: 20, minutes: 375}))]).toEqual(['rises to ₹100.00', 'RSI 14 falls below 30 on 15m', 'closed above CPR top on 5m', 'closes above SMA 20 on 1D']);
  expect(fill('{stock} {price} {x}', 'M&M', 3000, '10:00')).toBe('M&M 3,000.00 {x}');
});

const shape = (o: Partial<Shape> = {}): Shape => ({id: 'd1', part: '0', name: 'the trend line', frame: 5, at: ist('10:00:00'), price: 100, slope: 1, sig: 'x', ...o});
test('lines: counted in candles, without nights, weekends and holidays', () => {
  const at = (clock: string, day?: string, s = shape(), c?: Calendar) => lineAt(s, ist(clock, day), c), day = (d: string) => Date.parse(d) / 86_400_000;
  expect([at('10:00:00'), at('10:04:59'), at('10:05:00'), at('09:15:00'), at('15:29:59')]).toEqual([100, 100, 101, 91, 165]);
  expect(at('09:15:00', '2026-12-31')).toBe(166);
  expect(at('09:15:00', '2027-01-04')).toBe(316);                               // Friday and a weekend between
  expect(at('15:25:00', '2026-12-29')).toBe(90);
  expect(at('09:15:00', '2027-01-04', shape(), {off: new Set([day('2027-01-01')]), extra: new Set()})).toBe(241);
  expect(at('09:15:00', '2027-01-04', shape(), {off: new Set(), extra: new Set([day('2027-01-02')])})).toBe(391);
  expect(at('12:00:00', '2026-12-31', shape({frame: 375, at: ist('09:15:00')}))).toBe(101);
  expect(at('09:15:00', '2026-12-31', shape({frame: 60, at: ist('15:15:00')}))).toBe(101);
});
test('lines: a close through a moving line', () => {
  // The line: 98 at 09:15, then one more with each candle. The price stays behind, passes it, and falls back
  const c = five('2026-12-30', [97, 98, 101.5, 102, 101]), a = alert({kind: 'line', level: 0, minutes: 5, shape: shape({at: ist('09:15:00'), price: 98}), since: T('09:15:00')});
  expect(crossings(a, c, [], Infinity)).toEqual([{price: 101.5, at: T('09:30:00'), late: false, level: 100}]);
  expect(clocks(crossings({...a, direction: 'below'}, c, [], Infinity))).toEqual(['09:40']);
});
test('engine: a drawn line, touched, after it was moved, and after a holiday', async () => {
  const {w, store, make, go} = await world(), e = await make(), body = {symbol: 'SBIN', kind: 'line', direction: 'above', shape: shape()};
  await expect(e.add({...body, shape: {...shape(), slope: 'x'}})).rejects.toThrow('Choose a line');
  await expect(e.add({...body, minutes: 15})).rejects.toThrow('timeframe');
  await expect(e.add({...body, shape: shape({price: 95})})).rejects.toThrow('already at the trend line');
  // Not refused while the holidays since the line's candle are not known yet
  w.hours = ['2026-12-28', '2026-12-29']; await e.add({...body, symbol: 'M&M', shape: shape({at: ist('10:00:00', '2026-12-28'), price: 2990 - 150})}); await go(e, 0); expect(w.sent).toEqual([]); await e.remove(1);
  await e.add({...body, repeat: 'every', note: '{price}'}); await expect(e.add({...body, shape: shape({price: 101})})).rejects.toThrow('already have');
  w.prices.SBIN = 100.5; w.now = +T('10:05:01'); await go(e); expect(w.sent).toEqual([]);       // the line is at 101 by now
  w.prices.SBIN = 101.2; await go(e); expect(w.sent).toEqual(['7: 🔔 SBIN rose to the trend line at ₹101.00\nPrice ₹101.20 at 10:05:05\n101.20']);
  w.now = +T('10:10:00'); await go(e); await go(e); expect(w.sent.length).toBe(1); expect((await store.alerts())[0].armed).toBe(true);   // the line has moved away, so it is ready again
  const moved = await e.change(2, {shape: shape({price: 110, sig: 'y'})}); expect([moved.armed, moved.shape!.price]).toEqual([true, 110]);
  w.prices.SBIN = 111; await go(e); expect(w.sent.length).toBe(1); w.prices.SBIN = 112.5; await go(e); expect(w.sent.length).toBe(2);
  e.stop();
  // Two days later. The day between was a holiday, so the line is one day further, not two: 101 + 75 at 10:05
  w.now = +T('10:05:00', '2027-01-01'); w.hours = ['2026-12-30']; w.prices.SBIN = 150; const f = await make(); await f.change(2, {shape: shape({sig: 'z'}), direction: 'above'}); await go(f); await go(f); expect(w.sent.length).toBe(2);
  w.prices.SBIN = 177; await go(f); expect(w.sent[2]).toContain('at ₹176.00'); f.stop();
  expect((await store.alerts())[0].shape).toEqual(shape({sig: 'z'}));
});
