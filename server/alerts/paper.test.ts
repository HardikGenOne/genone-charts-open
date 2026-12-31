import {expect, test} from 'bun:test';
import {folder, Store} from './db';
import {Engine} from './engine';
import {Costs, type Paper, type Plan} from './paper';

const Day = '2026-12-16', T = (clock: string) => +new Date(`${Day}T${clock}+05:30`);
const Plans: Record<string, Plan[]> = {[Day]: [{symbol: 'INFY', side: 'buy'}, {symbol: 'WIPRO', side: 'sell'}, {symbol: 'TITAN', side: 'buy'},
  {symbol: 'LUPIN', side: 'sell', stop: 1, target: 2}, {symbol: 'CIPLA', side: 'buy', stop: 1, target: 2}, {symbol: 'NTPC', side: 'buy', stop: 1, target: 2}, {symbol: 'COLPAL', side: 'sell', stop: 1, target: 2}]};
const First: Record<string, number> = {INFY: 1500, WIPRO: 1000, TITAN: 1200, LUPIN: 2000, CIPLA: 100, NTPC: 200, COLPAL: 150};
async function world(db = folder()) {
  const w = {now: T('08:50:00'), status: 'live', prices: {...First} as Record<string, number>, trade: null as number | null, candles: {} as Record<string, object[]>, sent: [] as string[], asked: [] as string[]}, store = new Store(await db);
  const ask = async (url: string, init?: RequestInit) => {
    if (url.startsWith('https://api.telegram.org')) { w.sent.push(JSON.parse(init!.body as string).text); return Response.json({ok: true, result: {}}); }
    w.asked.push(url);
    if (url.includes('/candles')) return Response.json({candles: w.candles[/stocks\/([^/]+)/.exec(url)![1]] ?? [], next_cursor: null});
    return Response.json({status: w.status, quotes: new URL(url).searchParams.get('symbols')!.split(',').map(s => ({symbol: s, ltp: w.prices[s], last_trade_timestamp: new Date(w.trade ?? w.now).toISOString(), stale: false}))});
  };
  await store.setUp(); await store.set('telegram-chat', '7');
  const make = async () => { const e = new Engine({store, market: () => ({url: 'https://market.test', token: 'M'}), botToken: () => 'BOT', ask, now: () => w.now, where: 'mac', plans: Plans}); await e.load(); return e as Engine & {paper: Paper}; };
  const at = async (e: Engine & {paper: Paper}, clock: string) => { w.now = T(clock); await e.step(); await e.paper.settle(); await e.send(); await Bun.sleep(5); await e.send(); };
  const of = (e: Engine & {paper: Paper}, s: string) => e.paper.trades.find(t => t.symbol === s)!;
  return {w, make, at, of};
}
/** Prices every 10 seconds, so that there is no pause */
const run = async (at: (e: Engine & {paper: Paper}, c: string) => Promise<void>, e: Engine & {paper: Paper}, from: string, to: string) => { for (let t = T(from); t <= T(to); t += 10_000) await at(e, new Date(t + 19_800_000).toISOString().slice(11, 19)); };

test('paper: costs of ₹1,00,000 bought and sold, and the sell side of a short', () => {
  expect(Costs.of(1000, 1000, 100, 'buy')).toBeCloseTo(35.48, 2);
  expect(Costs.of(2000, 1000, 100, 'sell') - Costs.of(2000, 1000, 100, 'buy')).toBeCloseTo(100_000 * (0.00025 - 0.00003), 6);
});
test('paper: the whole day', async () => {
  const {w, make, at, of} = await world(), e = await make();
  expect(Plans[Day].length).toBe(7);
  await at(e, '09:05:00'); expect(w.asked).toEqual([]);
  // The opening auction and a market that is not live yet are no entry
  w.trade = T('09:08:00'); await at(e, '09:15:02'); w.trade = null; w.status = 'closed'; await at(e, '09:15:04'); expect(w.sent).toEqual([]);
  w.status = 'live'; await at(e, '09:15:06');
  expect(w.sent.length).toBe(7);
  expect(w.sent[0]).toBe('📝 Paper trade: BUY INFY\n66 shares at ₹1,500.00, 09:15:06\n₹20,000.00 of own money × 5\nCloses at 15:10');
  expect(w.sent[3]).toBe('📝 Paper trade: SELL LUPIN\n50 shares at ₹2,000.00, 09:15:06\n₹20,000.00 of own money × 5\nStop ₹2,020.00 · Target ₹1,960.00\nCloses at 15:10 if neither is hit');
  expect([of(e, 'CIPLA').stop, of(e, 'CIPLA').target]).toEqual([99, 102]);
  Object.assign(w.prices, {LUPIN: 2019.95, CIPLA: 101.9, INFY: 1300}); await at(e, '09:15:10'); expect(w.sent.length).toBe(7);
  Object.assign(w.prices, {LUPIN: 2021, CIPLA: 102.1, NTPC: 197.5, COLPAL: 147}); await at(e, '09:15:14');
  expect(['LUPIN', 'CIPLA', 'NTPC', 'COLPAL'].map(s => [of(e, s).reason, of(e, s).exit])).toEqual([['stop', 2021], ['target', 102.1], ['stop', 197.5], ['target', 147]]);
  expect(w.sent[7]).toBe('🛑 Stop hit: LUPIN paper trade (SELL)\n₹2,000.00 to ₹2,021.00, 09:15:14\nP&L −₹1,050.00, after costs −₹1,085.55 (−5.43% of ₹20,000.00)');
  await run(at, e, '15:09:00', '15:09:50'); expect(w.sent.length).toBe(11);
  Object.assign(w.prices, {INFY: 1510, WIPRO: 1010, TITAN: 1200}); await at(e, '15:10:00');
  expect(w.sent.length).toBe(15); expect(w.sent[11]).toContain('INFY paper trade (BUY)\n₹1,500.00 to ₹1,510.00, 15:10:00\nP&L +₹660.00, after costs +₹624.68');
  expect(w.sent[14]).toStartWith('📊 Paper trading, 2026-12-16\n🟢 BUY INFY +₹624.68\n🔴 SELL WIPRO −₹1,035.55'); expect(w.sent[14]).toContain('3 of 7 made money');
  // Started again: nothing is traded or said twice
  const f = await make(); f.paper.retell(); await at(f, '15:11:00'); expect(w.sent.length).toBe(15); expect(f.paper.trades.length).toBe(7);
});
test('paper: two copies during a deployment trade once', async () => {
  const {w, make, at} = await world(), a = await make(), b = await make();
  w.now = T('09:15:01'); await Promise.all([a.step(), b.step()]); await a.send(); await b.send(); await Bun.sleep(5);
  expect(w.sent.length).toBe(7);
  w.prices.COLPAL = 160; w.now += 2000; await Promise.all([a.step(), b.step()]); await a.send(); await b.send(); await Bun.sleep(5); expect(w.sent.length).toBe(8);
});
test('paper: a stop during a pause is found in the candles, before a later target counts', async () => {
  const {w, make, at, of} = await world(), a = await make(); await at(a, '09:15:01'); a.stop();
  const c = (clock: string, open: number, high: number, low: number, close = open) => ({timestamp: new Date(T(clock)).toISOString(), open, high, low, close});
  w.candles.CIPLA = [c('09:15:00', 100, 101, 90), c('10:00:00', 99.5, 100, 98.9), c('10:30:00', 100, 103, 100)];
  w.candles.NTPC = [c('10:29:00', 200, 201, 199)]; w.prices.CIPLA = 103;
  const b = await make(); await at(b, '10:30:30');
  expect([of(b, 'CIPLA').reason, of(b, 'CIPLA').exit, of(b, 'CIPLA').late]).toEqual(['stop', 99, true]);
  expect(w.sent.at(-1)).toContain('10:00\n'); expect(of(b, 'NTPC').status).toBe('open');
});
test('paper: not closed in time, and never started', async () => {
  const {w, make, at, of} = await world(), a = await make(); w.prices.LUPIN = 0; await at(a, '09:20:00'); expect(w.sent.at(-1)).toContain('no live price since 09:15 yet for LUPIN'); a.stop();
  for (const s of Object.keys(First)) w.candles[s] = [{timestamp: new Date(T('15:09:00')).toISOString(), open: First[s], high: First[s], low: First[s], close: First[s]}, {timestamp: new Date(T('15:10:00')).toISOString(), open: First[s] * 1.001, high: First[s] * 1.001, low: First[s], close: First[s]}];
  const b = await make(); w.now = T('18:00:00');
  for (let i = 0; i < 8; i++) { w.now += 31_000; await b.step(); await b.paper.settle(); } await b.send(); await Bun.sleep(5); await b.send();
  expect(of(b, 'LUPIN').status).toBe('skipped'); expect([of(b, 'INFY').status, of(b, 'INFY').exit, of(b, 'INFY').late]).toEqual(['closed', 1501.5, true]);
  expect(w.sent.at(-1)).toContain('1 skipped');
});
