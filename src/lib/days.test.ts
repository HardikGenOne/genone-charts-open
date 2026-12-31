import {expect, test} from 'bun:test';
import type {RawStock} from '@/engine/rules.js';
import {type Added, addDays, bringUp, type DayEntry} from './days';

const start = Date.parse('2026-12-24T09:15:00Z') / 1000, bars = Array.from({length: 75}, (_, i) => [start + i * 300, 100, 102, 98, 101, 10]) as RawStock['bars'];
const raw = {symbol: 'X', tick: 0.05, jumps: [], bars, index: new Map(bars.map((b, i) => [b[0], i])), days: [{date: '2026-12-24', cpr_bottom: 90, pivot: 90.5, cpr_top: 91, width_pct: 1, base: 'Open', narrower: null, wider: null, zones: [], start, end: start + 74 * 300}]} as unknown as RawStock;
raw.barsOf = d => raw.bars.slice(raw.index.get(d.start), raw.index.get(d.end)! + 1);
const day = (date: string, price: number, n = 75) => ({date, closes: {X: price}, stocks: {X: Array.from({length: n}, (_, i) => [i, price, price + 1, price - 1, price, 5] as [number, number, number, number, number, number])}});

test('a new day gets its CPR from the day before, by the official close', () => {
  const s = addDays(raw, 100.4, [day('2026-12-28', 105), day('2026-12-29', 130)]);
  expect(s.days.map(d => d.date)).toEqual(['2026-12-24', '2026-12-28', '2026-12-29']);
  expect(s.days[1].pivot).toBe(100.133333);
  expect(s.days[1].zones).toEqual([[1, '2026-12-24', 90, 91]]);        // never touched, so it stays as a level
  expect([s.days[2].base, s.jumps]).toEqual(['Price jump above 20%', [['2026-12-29', 23.8]]]);
  expect(s.barsOf(s.days[2]).length).toBe(75);
  expect(raw.days.length).toBe(1);                                    // the stored stock itself is not changed
});
test('days the stock did not trade, or already has, are left out; an early last trade gets a candle to close on', () => {
  expect(addDays(raw, 100, [{date: '2026-12-28', closes: {}, stocks: {}}, day('2026-12-24', 5)]).days.length).toBe(1);
  const s = addDays(raw, 100, [day('2026-12-28', 105, 65)]);
  expect(s.bars[s.bars.length - 1]).toEqual([Date.parse('2026-12-28T15:10:00Z') / 1000, 105, 105, 105, 105, 1]);
});
test('the stock list is brought up to the newest day', () => {
  const entry = (date: string, close: number): DayEntry => ({date, file: `${date}-0123456789`, stocks: {X: [100, 112, 98, close, 1]}});
  const info = {symbol: 'X', to: '2026-12-24', close: 100, change: 1, next: [1, 2, 3, 4] as [number, number, number, number], spark: [98, 99, 100]}, entries = [entry('2026-12-28', 104), entry('2026-12-29', 110)], up = bringUp<typeof info & {added?: Added}>(info, entries);
  expect([up.to, up.close, up.change!.toFixed(2), up.spark, up.added]).toEqual(['2026-12-29', 110, '5.77', [100, 104, 110], {close: 100, to: '2026-12-24', files: entries.map(e => e.file)}]);
  expect(up.next.slice(0, 3).map(x => x.toFixed(2))).toEqual(['105.00', '106.67', '108.33']);
  expect(bringUp({...info, symbol: 'Y'}, entries).to).toBe('2026-12-24');
});
