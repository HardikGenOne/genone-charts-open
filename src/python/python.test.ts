import {beforeAll, expect, test} from 'bun:test';
import {readFileSync} from 'node:fs';
import {loadPyodide} from 'pyodide';
import {stockUpTo} from '@/demo/market';
import {calculate, startOf, StudyIds} from '@/engine/indicators';
import {type Bar, type Day, type RawStock, runOn, rsiOf} from '@/engine/rules.js';
import {type Answer, lineNames, runner, type Runner} from './host';

const text = (p: string) => readFileSync(decodeURIComponent(new URL(p, import.meta.url).pathname), 'utf8'), cpr = text('./examples/cpr_retest.py');
let run: Runner;
beforeAll(async () => { run = runner(await loadPyodide({jsglobals: {}, indexURL: decodeURIComponent(new URL('../../node_modules/pyodide/', import.meta.url).pathname)}), text('./engine.py')); }, 30_000);
/** Days from 09:15 with these candles, and a CPR of 99, 100 and 101 */
function stock(...days: [o: number, h: number, l: number, c: number][][]): RawStock {
  const bars: Bar[] = [], D: Day[] = [];
  days.forEach((day, n) => {
    const at = (20_000 + n) * 86_400 + 555 * 60;
    day.forEach(([o, h, l, c], i) => bars.push([at + i * 300, o, h, l, c, 100]));
    D.push({date: new Date(at * 1000).toISOString().slice(0, 10), cpr_bottom: 99, pivot: 100, cpr_top: 101, width_pct: 2, base: 'Open', narrower: null, wider: null, zones: [], start: at, end: at + (day.length - 1) * 300});
  });
  return {symbol: 'X', tick: 0.05, jumps: [], bars, days: D, index: new Map(bars.map((b, i) => [b[0], i])), barsOf: () => []};
}
const flat = (n: number, p = 100): [number, number, number, number][] => Array.from({length: n}, () => [p, p, p, p]);
const trades = (a: Answer) => { if ('problem' in a) throw new Error(`${a.problem.line}: ${a.problem.text}`); return a.result.trades.map(t => [t.side, (t.entry_time % 86_400 - 555 * 60) / 300, t.entry, t.stop, t.target, (t.exit_time % 86_400 - 555 * 60) / 300, t.exit, t.reason]); };
const problem = (s: RawStock, code: string) => { const a = run(s, code); return 'problem' in a ? [a.problem.line, a.problem.text] : null; };

test('the CPR strategy in Python gives the same trades as the site’s own, also with other settings', () => {
  for (const symbol of ['ZENBANK', 'QUBITRA']) for (const [minWidth, maxWidth, target, maxTrades, lastEntry] of [[0.2, 0.7, 2.2, 2, '12:20'], [0, 5, 1, 5, '14:00']] as const) {
    const s = stockUpTo(symbol, '2026-12-29'), want = runOn(s, 'retest', {minWidth, maxWidth, buffer: 0.1, target, maxTrades, lastEntry, squareOff: '15:10'}, {side: 'both', trend: {on: false, minutes: 120, length: 21}, rsi: {on: false, length: 14, low: 30, high: 70}}).trades;
    const got = run(s, cpr.replace(/MIN_WIDTH = [\d.]+/, `MIN_WIDTH = ${minWidth}`).replace(/MAX_WIDTH = [\d.]+/, `MAX_WIDTH = ${maxWidth}`).replace(/TARGET = [\d.]+/, `TARGET = ${target}`).replace(/MAX_TRADES = \d+/, `MAX_TRADES = ${maxTrades}`).replace(/LAST_ENTRY = "[\d:]+"/, `LAST_ENTRY = "${lastEntry}"`));
    if ('problem' in got) throw new Error(got.problem.text);
    const own = (T: typeof want) => T.map(t => [t.date, t.side, t.entry_time, t.entry, t.stop, t.target, t.exit_time, t.exit, t.reason, t.points, t.width_pct]);
    expect(want.length).toBeGreaterThan(20);
    expect(own(got.result.trades)).toEqual(own(want));
  }
});
test('orders at the next open, stops, targets, exits and the end of the day', () => {
  const at = (n: number, order: string, more = '') => `def on_candle(c, day):\n    if c.number == ${n}: ${order}\n${more}`;
  expect(trades(run(stock([...flat(3), [101, 104, 101, 103], ...flat(5)]), at(2, 'buy(stop=98, target=103.5)')))).toEqual([['Long', 3, 101, 98, 103.5, 3, 103.5, 'Target']]);
  // The open is beyond the stop: out at the open, not at the better stop price
  expect(trades(run(stock([...flat(3), ...flat(1), [97, 97, 96, 96], ...flat(5)]), at(2, 'buy(stop=98)')))).toEqual([['Long', 3, 100, 98, null, 4, 97, 'Stop']]);
  expect(trades(run(stock([...flat(3), [97, 99, 96, 98], ...flat(5)]), at(2, 'buy(stop=98)')))).toEqual([]);
  expect(trades(run(stock([...flat(3), ...flat(1), ...flat(1, 102), ...flat(5)]), at(2, 'short()', '    if c.number == 3: exit_trade()\n')))).toEqual([['Short', 3, 100, null, null, 4, 102, 'Exit by the code']]);
  expect(trades(run(stock([...flat(3), ...flat(3), [100, 100, 98.9, 99], ...flat(5)]), at(2, 'buy(stop=95)', '    if c.number == 4: day.trade.stop = 99\n')))).toEqual([['Long', 3, 100, 95, null, 6, 99, 'Stop']]);
  expect(trades(run(stock(flat(75)), at(2, 'buy()')))).toEqual([['Long', 3, 100, null, null, 71, 100, 'Square-off']]);
  expect(trades(run(stock(flat(75)), 'LAST_ENTRY = "09:30"\nMAX_TRADES = 1\n' + at(3, 'buy()')))).toEqual([]);
  expect(trades(run(stock(flat(75), flat(75)), 'MAX_TRADES = 1\ndef on_candle(c, day):\n    if day.trade: exit_trade()\n    else: buy()\n')).length).toBe(2);
});
test('indicators are the chart’s, and later candles can’t be read', () => {
  const s = stockUpTo('ZENBANK', '2026-12-29'), rsi = rsiOf(s.bars, 14), n = s.index.get(s.days[40].start)! + 9, day = s.days[40].date;
  const a = run(s, `def on_candle(c, day):\n    if day.date == "${day}" and c.number == 9:\n        b = bollinger(20)\n        print(rsi(14), rsi(14, ago=2), b.upper > b.middle > b.lower, sma(length=5, source="open"), len(day.candles), day.candles[-1].close == c.close)\n`);
  const sma = s.bars.slice(n - 4, n + 1).reduce((x, b) => x + b[1], 0) / 5, got = a.printed.trim().split(' ');
  expect(+got[0]).toBeCloseTo(rsi.get(s.bars[n][0])!, 8); expect(+got[1]).toBeCloseTo(rsi.get(s.bars[n - 2][0])!, 8); expect(+got[3]).toBeCloseTo(sma, 8);
  expect([got[2], got[4], got[5]]).toEqual(['True', '10', 'True']);
  expect(problem(s, 'def on_candle(c, day): rsi(14, ago=-1)')![1]).toContain('Later candles');
  const every = run(s, `def on_candle(c, day):\n    if day.date == "${day}" and c.number == 9: print("|".join(repr(list(x) if isinstance(x, tuple) else [x]) for x in (${StudyIds.map(id => `${id}()`).join(', ')})))\n`);
  if ('problem' in every) throw new Error(every.problem.text);
  const pivots = new Map(s.days.map(d => [d.date, d.pivot]));
  every.printed.trim().split('|').forEach((x, k) => { const id = StudyIds[k], want = calculate(id, startOf(id), s.bars, {frame: 5, pivot: d => pivots.get(d)}).lines.map(l => l[n]), have = JSON.parse(x.replaceAll('nan', 'null')) as (number | null)[]; expect(have.length).toBe(want.length); have.forEach((v, i) => (v === null ? expect([id, want[i]]).toEqual([id, NaN]) : expect(v).toBeCloseTo(want[i], 6))); });
  for (const id of StudyIds) { const names = lineNames(id); expect([id, names.every(x => /^[a-z]\w*$/.test(x)), new Set(names).size]).toEqual([id, true, names.length]); }
});
test('mistakes are explained, with their line', () => {
  const s = stock(flat(75));
  expect(problem(s, 'x = 1\ndef on_candle(c, day)\n    pass')![0]).toBe(2);
  expect(problem(s, 'def on_candle(c, day):\n    y = 1\n    return c.clos')).toEqual([3, expect.stringContaining('clos')]);
  expect(problem(s, 'x = 1')![1]).toContain('on_candle(c, day)');
  expect(problem(s, 'def on_candle(c, day):\n    print(day.waiting)')).toEqual([2, expect.stringContaining('set it first')]);
  expect(problem(s, 'def on_candle(c, day):\n    buy(limit=100, stop=101)')).toEqual([2, expect.stringContaining('must be below')]);
  expect(problem(s, 'def on_candle(c, day):\n    sma(0)')).toEqual([2, expect.stringContaining('1 to 500')]);
  expect(problem(s, 'def on_candle(c, day):\n    sma(size=4)')).toEqual([2, expect.stringContaining('length, source')]);
  expect(problem(s, 'MAX_TRADES = "2"\ndef on_candle(c, day): pass')![1]).toContain('MAX_TRADES');
  expect(problem(s, 'def on_candle(c, day):\n    raise SystemExit("x")')![0]).toBe(2);
  // Nothing of the browser can be reached, and too much printing is cut off
  expect(problem(s, 'from js import fetch\ndef on_candle(c, day): pass')![0]).toBe(1);
  expect(run(s, 'def on_candle(c, day): print("x" * 5000)').printed.length).toBeLessThan(21_000);
  // One run leaves nothing behind for the next
  run(s, 'left = 1\ndef on_candle(c, day): pass');
  expect(problem(s, 'def on_candle(c, day):\n    left')).toEqual([2, expect.stringContaining('NameError')]);
});
test('entries inside a candle, stops in % and a part closed at the target', () => {
  const code = (order: string) => `MAX_TRADES = 1\nLAST_ENTRY = "09:25"\ndef on_candle(c, day):\n    if c.number == 0: ${order}`, own = 'buy(above=100, max_price=102, stop_percent=1, target_percent=2, target_part=50)', one = (next: [number, number, number, number][], order = own) => { const a = run(stock([...flat(1), ...next, ...flat(75, 101).slice(next.length)]), code(order)); if ('problem' in a) throw new Error(a.problem.text); return a.result.trades.map(t => [t.entry, t.stop, t.target, t.part?.[2] ?? null, t.exit, t.reason, +t.points.toFixed(4)]); };
  expect(one([[100, 101, 100, 101]])).toEqual([[100, 99, 102, null, 101, 'Square-off', 1]]);
  expect(one([[99.5, 100, 99.5, 100]])).toEqual([]);                                 // touched, not crossed
  expect(one([[100, 100, 99, 99], [100, 103, 100, 103]])).toEqual([]);               // the 3rd candle is too late
  expect(one([[101, 101, 101, 101]])).toEqual([[101, 100, 103, null, 101, 'Square-off', 0]]);   // opened beyond: in at the open, stop and target from there
  expect(one([[102, 103, 102, 103]])).toEqual([]);                                   // already 2% up
  expect(one([[100, 101, 100, 101], [101, 103, 101, 103]])).toEqual([[100, 99, 102, 102, 101, 'Square-off', 1.5]]);
  expect(one([[100, 101, 100, 101], [101, 103, 98, 98]])).toEqual([[100, 99, 102, 102, 99, 'Stop', 0.5]]);
  expect(one([[100, 101, 100, 101], [101, 103, 98, 102]])).toEqual([[100, 99, 102, 102, 99, 'Stop', 0.5]]);
  expect(one([[100, 101, 100, 101], [101, 104, 98.9, 98.9], [98, 98, 98, 98]])).toEqual([[100, 99, 102, null, 99, 'Stop', -1]]);   // the low is nearer the open, so it counts as first
  expect(one([[100, 100, 98.5, 99], [99, 99, 97, 97]], own.replace('buy', 'short').replace('above', 'below').replace('max_price=102', 'min_price=98'))).toEqual([[100, 101, 98, 98, 101, 'Stop', 0.5]]);
  const s = stock(flat(75), flat(75, 101), flat(75, 102));
  expect(run(s, 'def on_day(day): print(len(day.previous), day.previous[1].high if len(day.previous) > 1 else None)\ndef on_candle(c, day): pass').printed.trim().split('\n')).toEqual(['0 None', '1 None', '2 100.0']);
  expect(problem(s, code('buy(limit=99, above=100)'))![1]).toContain('either limit');
  expect(problem(s, code('buy(target_part=50)'))![1]).toContain('needs a target');
  expect(problem(s, code('buy(stop_percent=0)'))![1]).toContain('more than 0');
});
