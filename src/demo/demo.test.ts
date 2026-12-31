import {expect, test} from 'bun:test';
import {readFileSync} from 'node:fs';
import {runOn} from '@/engine/rules.js';
import {tick} from '@/lib/market';
import {candlesOf, clockOf, Companies, infoOf, quoteOf, shiftFor, statusAt, stockUpTo} from './market';

const at = (iso: string) => Date.parse(iso);
test('the sample market is open at every hour of every day', () => {
  for (let t = at('2026-12-25T00:00:00Z'); t < at('2027-01-05T00:00:00Z'); t += 7 * 60_000) { const now = t + shiftFor(t), m = clockOf(now) % 86_400 / 60; expect(statusAt(now)).toBe('live'); expect(m >= 570 && m < 840).toBe(true); expect(Math.abs(clockOf(now) - clockOf(t))).toBeLessThan(3 * 86_400); }
  expect(shiftFor(at('2026-12-30T05:00:00Z'))).toBe(0);
});
test('sample candles are sound, and the same each time', () => {
  for (const [symbol] of Companies) {
    const s = stockUpTo(symbol, '2026-12-29');
    for (const [, o, h, l, c, v] of s.bars) if (!(l > 0 && l <= Math.min(o, c) && h >= Math.max(o, c) && v > 0)) throw new Error(`${symbol} ${[o, h, l, c, v]}`);
    expect(s.days.length).toBeGreaterThan(400);
    expect(s.days.slice(1).every(d => d.cpr_bottom! <= d.pivot! && d.pivot! <= d.cpr_top!)).toBe(true);
  }
  expect(stockUpTo('ZENBANK', '2026-12-29').bars).toEqual(stockUpTo('ZENBANK', '2026-12-29').bars);
  const s = stockUpTo('ZENBANK', '2026-12-29'), i = infoOf(Companies[0], '2026-12-29');
  expect([s.bars.at(-1)![4], i.spark.length]).toEqual([i.close, 40]);
  expect(runOn(s, 'retest', {minWidth: 0.1, maxWidth: 0.8, buffer: 0.1, target: 2, maxTrades: 2, lastEntry: '13:00', squareOff: '15:10'}, {side: 'both', trend: {on: false, minutes: 120, length: 21}, rsi: {on: false, length: 14, low: 30, high: 70}}).trades.length).toBeGreaterThan(50);
});
test('sample live prices move, stay inside their candles and end as the finished ones', () => {
  const start = at('2026-12-30T06:00:00Z'), prices = new Set<number>(), five = new Map();
  for (let t = start; t < start + 300_000; t += 2000) { const q = quoteOf('ZENBANK', t), [c] = candlesOf('ZENBANK', 5, '2026-12-30', '2026-12-31', t).slice(-1); prices.add(q.ltp!); expect(c.complete).toBe(false); expect([c.close, c.low <= q.ltp! && q.ltp! <= c.high]).toEqual([q.ltp!, true]); tick(five, q.ltp!, q.last_trade_timestamp!); }
  expect(prices.size).toBeGreaterThan(20);
  const done = candlesOf('ZENBANK', 5, '2026-12-30', '2026-12-31', start + 300_000).at(-2)!, mine = [...five.values()][0];
  expect([done.complete, mine.high <= done.high, mine.low >= done.low]).toEqual([true, true, true]);
  expect(candlesOf('ZENBANK', 375, '2026-12-28', '2026-12-31', start).map(c => [c.session_date, c.complete])).toEqual([['2026-12-28', true], ['2026-12-29', true], ['2026-12-30', false]]);
});
test('sample companies are not real ones', () => {
  const real = new Set(Object.keys(JSON.parse(readFileSync(new URL('../lib/logos.json', import.meta.url), 'utf8'))));
  expect(Companies.filter(c => real.has(c[0]))).toEqual([]);
  expect(new Set(Companies.map(c => c[0])).size).toBe(Companies.length);
});
