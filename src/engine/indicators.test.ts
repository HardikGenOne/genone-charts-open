import {expect, test} from 'bun:test';
import {calculate, paramsOf, startOf, Studies, StudyIds} from './indicators';
import {type Bar, rsiOf} from './rules.js';

/** 12 days of made-up 5-minute candles, the same each time */
const bars: Bar[] = [];
let seed = 7, last = 500;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647, cents = (x: number) => Math.round(x * 20) / 20;
for (let day = 20_000; bars.length < 900; day++) {
  if ((day + 4) % 7 % 6 === 0) continue;
  for (let k = 0; k < 75; k++) { const o = last, c = cents(o + (random() - 0.5) * 4), h = cents(Math.max(o, c) + random() * 2), l = cents(Math.min(o, c) - random() * 2); bars.push([day * 86400 + (555 + k * 5) * 60, o, h, l, c, Math.floor(random() * 5000)]); last = c; }
}
const around = {frame: 5};
const near = (a: number, b: number) => { if (a !== a || b !== b) expect([a, b]).toEqual([NaN, NaN]); else expect(Math.abs(a - b)).toBeLessThan(1e-6 * Math.max(1, Math.abs(b))); };

test('every indicator has values, and one for each line', () => {
  for (const id of StudyIds) {
    const {lines} = calculate(id, startOf(id), bars, around);
    expect(lines.length).toBe(Studies[id].lines.length);
    lines.forEach((l, k) => { if (id === 'vwap' && k) return; expect([id, k, l.some(v => Number.isFinite(v)), l.some(v => Math.abs(v) === Infinity)]).toEqual([id, k, true, false]); });
  }
});
test('live prices give the same values as starting again', () => {
  for (const id of StudyIds) for (const cut of [bars.length, 601 /* the first candle of a day */, 30]) {
    const own = bars.slice(0, cut).map(b => [...b] as Bar), live = calculate(id, startOf(id), own, around), b = own[cut - 1];
    for (const move of [3, -6, 1.5]) { b[4] += move; b[2] = Math.max(b[2], b[4]); b[3] = Math.min(b[3], b[4]); b[5] += 900; live.redo(); }
    calculate(id, startOf(id), own, around).lines.forEach((l, k) => near(live.lines[k][cut - 1], l[cut - 1]));
  }
});
test('RSI and SMA are the ones of the alerts', () => {
  const rsi = calculate('rsi', startOf('rsi'), bars, around).lines[0], same = rsiOf(bars, 14), sma = calculate('sma', startOf('sma'), bars, around).lines[0];
  bars.forEach((b, i) => { near(rsi[i], same.get(b[0]) ?? NaN); near(sma[i], i < 19 ? NaN : bars.slice(i - 19, i + 1).reduce((n, x) => n + x[4], 0) / 20); });
});
test('pivot points use the close behind the CPR', () => {
  const d = bars.slice(0, 75), h = Math.max(...d.map(b => b[2])), l = Math.min(...d.map(b => b[3])), close = d[74][4] + 0.7;
  near(calculate('pivots', startOf('pivots'), bars, {frame: 5, pivot: () => (h + l + close) / 3}).lines[0][80], (h + l + close) / 3);
  near(calculate('previous', startOf('previous'), bars, around).lines[2][80], d[74][4]);
});
test('saved settings that are no longer possible go back to the start', () => {
  expect(paramsOf('sma', {length: 50, source: 'moon'})).toEqual({length: 50, source: 'close'});
  expect(paramsOf('sma', {length: 0})).toEqual({length: 20, source: 'close'});
});
