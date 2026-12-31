// Every indicator the chart can add: its settings, its lines, and how it is calculated.
// Each one goes through the candles once. A candle that is still forming is calculated with keep = false, which changes nothing that
// is remembered, so a live price only costs one more step and gives the same value as starting again from the first candle.
import type {Bar} from './rules.js';

export type Params = Record<string, number | string>;
export interface Input { key: string; label: string; value: number | string; min?: number; max?: number; step?: number; whole?: boolean; options?: [value: string, name: string][] }
export type Ink = 'accent' | 'tc' | 'bc' | 'up' | 'down' | 'signal' | 'text' | 'dim';
export interface Line {
  name: string; ink: Ink; width?: number; dash?: 0 | 1 | 2;
  /** level: flat pieces, one for each new value. dots, above and below: a mark at each candle that has one.
   *  bars: from zero, stronger while moving away from it. turns: from zero, green while rising and red while falling. volume: from zero, in the candle's colour */
  as?: 'line' | 'level' | 'dots' | 'above' | 'below' | 'bars' | 'turns' | 'volume';
  /** Drawn so many candles later, or earlier when negative */
  shift?: (p: Params) => number;
}
/** One candle. Gives a value for each line, NaN where there is none yet */
export type Step = (b: Bar, keep: boolean) => number[];
export interface Around { /** Minutes in a candle */ frame: number; /** The day's pivot as the CPR has it */ pivot?: (date: string) => number | null | undefined }
export type Group = 'Averages' | 'Trend' | 'Bands and channels' | 'Levels' | 'Momentum' | 'Volatility' | 'Volume';
export interface Study {
  name: string; /** On the chart */ short?: string; group: Group; what: string; /** Other words people search for */ also?: string;
  /** In a pane of its own under the prices */
  pane?: boolean; inputs: Input[]; lines: Line[]; make: (p: Params, around: Around) => Step;
  /** Pairs of lines with a soft fill between them. turn: green while the first is above the second, red otherwise */
  fills?: {of: [number, number]; turn?: boolean}[];
  levels?: (p: Params) => number[]; digits?: number; big?: boolean;
  /** The line starts again at each new day, week or month */
  restart?: (p: Params) => string;
  /** Why there is nothing to see on this timeframe */
  problem?: (p: Params, frame: number) => string;
}

// ───── Building blocks. Each takes a value and gives a result, NaN until there are enough values ─────
type One = (v: number, keep: boolean) => number;
/** The last n values, the newest included */
class Last {
  private b: Float64Array; private c = 0; private i = 0; full = false;
  constructor(readonly n: number) { this.b = new Float64Array(n); }
  push(v: number, keep: boolean) { this.i = this.c % this.n; this.b[this.i] = v; this.full = this.c + 1 >= this.n; if (keep) this.c++; }
  /** k values before the newest */
  at(k: number) { return this.b[(this.i - k + this.n) % this.n]; }
  get round() { return this.i === this.n - 1; }
}
function sum(n: number): One {
  const w = new Last(n);
  let before = 0;                                          // of all values but the newest
  return (v, keep) => {
    if (v !== v) return NaN;
    w.push(v, keep);
    let all = before + v;
    if (w.full && w.round) { all = 0; for (let k = n - 1; k >= 0; k--) all += w.at(k); }   // added up again now and then, so that rounding never builds up
    if (keep) before = w.full ? all - w.at(n - 1) : all;
    return w.full ? all : NaN;
  };
}
const sma = (n: number): One => { const s = sum(n); return (v, keep) => s(v, keep) / n; };
/** Starts with the plain average of the first n values */
function smooth(n: number, share: number): One {
  let e = NaN, s = 0, c = 0;
  return (v, keep) => {
    if (v !== v) return NaN;
    const r = e === e ? e + share * (v - e) : c + 1 >= n ? (s + v) / n : NaN;
    if (keep) { s += v; c++; e = r; }
    return r;
  };
}
const ema = (n: number) => smooth(n, 2 / (n + 1)), rma = (n: number) => smooth(n, 1 / n);
/** Something worked out from the last n values */
const over = (n: number, f: (w: Last) => number): One => { const w = new Last(n); return (v, keep) => { if (v !== v) return NaN; w.push(v, keep); return w.full ? f(w) : NaN; }; };
const wma = (n: number) => over(n, w => { let s = 0; for (let k = 0; k < n; k++) s += w.at(k) * (n - k); return s / (n * (n + 1) / 2); });
const highest = (n: number) => over(n, w => { let m = w.at(0); for (let k = 1; k < n; k++) m = Math.max(m, w.at(k)); return m; });
const lowest = (n: number) => over(n, w => { let m = w.at(0); for (let k = 1; k < n; k++) m = Math.min(m, w.at(k)); return m; });
const mean = (w: Last) => { let s = 0; for (let k = 0; k < w.n; k++) s += w.at(k); return s / w.n; };
const deviation = (n: number) => over(n, w => { const m = mean(w); let s = 0; for (let k = 0; k < n; k++) s += (w.at(k) - m) ** 2; return Math.sqrt(s / n); });
/** The value n candles ago */
const ago = (n: number) => over(n + 1, w => w.at(n));
const change = (n = 1): One => { const old = ago(n); return (v, keep) => v - old(v, keep); };
const total = (): One => { let s = 0; return (v, keep) => { if (v !== v) return NaN; const r = s + v; if (keep) s = r; return r; }; };
const hma = (n: number): One => { const half = wma(Math.max(1, Math.floor(n / 2))), all = wma(n), end = wma(Math.max(1, Math.round(Math.sqrt(n)))); return (v, keep) => { const a = half(v, keep), b = all(v, keep); return end(2 * a - b, keep); }; };
const dema = (n: number): One => { const a = ema(n), b = ema(n); return (v, keep) => { const x = a(v, keep); return 2 * x - b(x, keep); }; };
const tema = (n: number): One => { const a = ema(n), b = ema(n), c = ema(n); return (v, keep) => { const x = a(v, keep), y = b(x, keep), z = c(y, keep); return 3 * (x - y) + z; }; };
function lsma(n: number): One {
  const mx = (n - 1) / 2, sxx = n * (n * n - 1) / 12;
  return over(n, w => { const my = mean(w); let s = 0; for (let k = 0; k < n; k++) s += (n - 1 - k - mx) * (w.at(k) - my); return my + (sxx ? s / sxx * mx : 0); });
}
function alma(n: number, offset: number, sigma: number): One {
  const m = offset * (n - 1), s = n / sigma, weights = Array.from({length: n}, (_, i) => Math.exp(-((i - m) ** 2) / (2 * s * s))), all = weights.reduce((a, b) => a + b, 0);
  return over(n, w => { let r = 0; for (let i = 0; i < n; i++) r += w.at(n - 1 - i) * weights[i]; return r / all; });
}
/** The true range: from the day's high to its low, or further if the close before was outside */
const trueRange = () => { const before = ago(1); return (b: Bar, keep: boolean) => { const c = before(b[4], keep); return c !== c ? b[2] - b[3] : Math.max(b[2], c) - Math.min(b[3], c); }; };
const atr = (n: number) => { const tr = trueRange(), a = rma(n); return (b: Bar, keep: boolean) => a(tr(b, keep), keep); };
/** The same as rsiOf in rules.js, which the strategies and the alerts use */
function rsi(n: number): One {
  const d = change(), up = rma(n), down = rma(n);
  return (v, keep) => { const x = d(v, keep); if (x !== x) return NaN; const u = up(Math.max(x, 0), keep), w = down(Math.max(-x, 0), keep); return u !== u ? NaN : w === 0 ? 100 : u === 0 ? 0 : 100 - 100 / (1 + u / w); };
}
const stoch = (n: number) => { const hi = highest(n), lo = lowest(n); return (v: number, high: number, low: number, keep: boolean) => { const h = hi(high, keep), l = lo(low, keep); return h !== h || v !== v ? NaN : h === l ? 50 : 100 * (v - l) / (h - l); }; };
const averages = {SMA: sma, EMA: ema, WMA: wma, RMA: rma, HMA: hma};
const average = (p: Params, n: number, key = 'type') => averages[p[key] as keyof typeof averages](n);

const Sources: Record<string, (b: Bar) => number> = {close: b => b[4], open: b => b[1], high: b => b[2], low: b => b[3], hl2: b => (b[2] + b[3]) / 2, hlc3: b => (b[2] + b[3] + b[4]) / 3, ohlc4: b => (b[1] + b[2] + b[3] + b[4]) / 4};
const SourceNames: [string, string][] = [['close', 'Close'], ['open', 'Open'], ['high', 'High'], ['low', 'Low'], ['hl2', 'Middle of high and low'], ['hlc3', 'High, low, close'], ['ohlc4', 'Open, high, low, close']];
const typical = Sources.hlc3, middle = Sources.hl2;

// ───── Days, weeks and months ─────
const dayOf = (t: number) => Math.floor(t / 86400), dates = new Map<number, string>();
const dateOf = (t: number) => { const d = dayOf(t); let s = dates.get(d); if (!s) dates.set(d, s = new Date(d * 86400_000).toISOString().slice(0, 10)); return s; };
/** A number that changes with each new day, week from Monday, or month */
export const periodOf = (t: number, period: string) => (period === 'day' ? dayOf(t) : period === 'week' ? Math.floor((dayOf(t) + 3) / 7) : +dateOf(t).slice(0, 4) * 12 + +dateOf(t).slice(5, 7));
type Ohlc = [open: number, high: number, low: number, close: number];
/** The finished period before the candle's own, once there is one */
function before(period: string, pivot?: Around['pivot']) {
  let id = -1, now: Ohlc | null = null, old: Ohlc | null = null;
  return (b: Bar, keep: boolean): Ohlc | null => {
    const own = periodOf(b[0], period), fresh = own !== id;
    let done = fresh ? now : old;
    // The CPR uses the exchange's official close, which is not in the 5-minute candles. It follows from the pivot
    if (fresh && done && period === 'day') { const p = pivot?.(dateOf(b[0])), c = p ? 3 * p - done[1] - done[2] : NaN; if (Math.abs(c / done[3] - 1) < 0.03) done = [done[0], done[1], done[2], c]; }
    if (keep) { now = fresh || !now ? [b[1], b[2], b[3], b[4]] : [now[0], Math.max(now[1], b[2]), Math.min(now[2], b[3]), b[4]]; id = own; old = done; }
    return done;
  };
}
const Periods: [string, string][] = [['day', 'Day'], ['week', 'Week'], ['month', 'Month']];
const needsLonger = (p: Params, frame: number) => (frame === 375 && p.period === 'day' ? 'choose week or month on 1D' : '');

// ───── Settings that many share ─────
const length = (value: number, label = 'Length', key = 'length', min = 1): Input => ({key, label, value, min, max: 500, step: 1, whole: true});
const factor = (value: number, label = 'Width (× deviation)', key = 'factor', max = 20, step = 0.1): Input => ({key, label, value, min: step, max, step});
const source = (value = 'close'): Input => ({key: 'source', label: 'Calculated from', value, options: SourceNames});
const kind = (value: keyof typeof averages, label = 'Kind of average', key = 'type'): Input => ({key, label, value, options: [['SMA', 'Simple (SMA)'], ['EMA', 'Exponential (EMA)'], ['WMA', 'Weighted (WMA)'], ['RMA', 'Smoothed (RMA)'], ['HMA', 'Hull (HMA)']]});
const band = (low: number, high: number, min = 0, max = 100): Input[] => [{key: 'low', label: 'Lower line', value: low, min, max, step: 1}, {key: 'high', label: 'Upper line', value: high, min, max, step: 1}];
const period = (value: string, label = 'From the last'): Input => ({key: 'period', label, value, options: Periods});
const n = (p: Params, key = 'length') => p[key] as number;
const zero = () => [0], bounds = (p: Params) => [n(p, 'high'), (n(p, 'high') + n(p, 'low')) / 2, n(p, 'low')], ends = (p: Params) => [n(p, 'high'), n(p, 'low')];

/** One average of one value */
const plain = (name: string, short: string, what: string, ink: Ink, len: number, f: (len: number) => One, min = 1): Study => ({
  name, short, group: 'Averages', what, inputs: [length(len, 'Length', 'length', min), source()], lines: [{name: short, ink}],
  make: p => { const of = Sources[p.source], a = f(n(p)); return (b, keep) => [a(of(b), keep)]; },
});
/** One line from the candle's own values */
const single = (make: (p: Params) => (b: Bar, keep: boolean) => number) => (p: Params): Step => { const f = make(p); return (b, keep) => [f(b, keep)]; };

const Pivots: Record<string, (o: Ohlc) => number[]> = {            // P, R1, S1, R2, S2, R3, S3
  Standard: ([, h, l, c]) => { const p = (h + l + c) / 3; return [p, 2 * p - l, 2 * p - h, p + h - l, p - h + l, h + 2 * (p - l), l - 2 * (h - p)]; },
  Fibonacci: ([, h, l, c]) => { const p = (h + l + c) / 3, r = h - l; return [p, p + 0.382 * r, p - 0.382 * r, p + 0.618 * r, p - 0.618 * r, p + r, p - r]; },
  Camarilla: ([, h, l, c]) => { const p = (h + l + c) / 3, r = 1.1 * (h - l); return [p, c + r / 12, c - r / 12, c + r / 6, c - r / 6, c + r / 4, c - r / 4]; },
  Woodie: ([, h, l, c]) => { const p = (h + l + 2 * c) / 4; return [p, 2 * p - l, 2 * p - h, p + h - l, p - h + l, h + 2 * (p - l), l - 2 * (h - p)]; },
};

export const Studies = {
  // ───── Averages ─────
  sma: plain('Moving average (SMA)', 'SMA', 'The plain average of the last candles', 'signal', 20, sma),
  ema: plain('Exponential moving average (EMA)', 'EMA', 'An average that gives newer candles more weight', 'accent', 20, ema),
  wma: plain('Weighted moving average (WMA)', 'WMA', 'Each newer candle counts one step more', 'tc', 20, wma),
  hma: plain('Hull moving average (HMA)', 'HMA', 'A smooth average with little delay', 'bc', 21, hma, 2),
  rma: plain('Smoothed moving average (SMMA)', 'SMMA', 'A slow average, the one inside RSI and ATR', 'dim', 14, rma),
  dema: plain('Double EMA (DEMA)', 'DEMA', 'An EMA with less delay', 'up', 20, dema),
  tema: plain('Triple EMA (TEMA)', 'TEMA', 'An EMA with even less delay', 'down', 20, tema),
  lsma: plain('Least squares moving average (LSMA)', 'LSMA', 'The end of a straight line fitted to the last candles', 'tc', 25, lsma, 2),
  alma: {name: 'Arnaud Legoux moving average (ALMA)', short: 'ALMA', group: 'Averages', what: 'A bell-shaped average, smooth and quick', inputs: [length(9), {key: 'offset', label: 'Offset', value: 0.85, min: 0, max: 1, step: 0.05}, {key: 'sigma', label: 'Sigma', value: 6, min: 1, max: 20, step: 0.5}, source()], lines: [{name: 'ALMA', ink: 'signal'}],
    make: p => { const of = Sources[p.source], a = alma(n(p), n(p, 'offset'), n(p, 'sigma')); return (b, keep) => [a(of(b), keep)]; }},
  vwma: {name: 'Volume weighted moving average (VWMA)', short: 'VWMA', group: 'Averages', what: 'Candles with more volume count more', inputs: [length(20), source()], lines: [{name: 'VWMA', ink: 'bc'}],
    make: p => { const of = Sources[p.source], a = sum(n(p)), v = sum(n(p)); return (b, keep) => { const x = a(of(b) * b[5], keep), y = v(b[5], keep); return [y ? x / y : NaN]; }; }},
  ribbon: {name: 'Moving average ribbon', short: 'Ribbon', group: 'Averages', what: 'Four averages at once', also: 'multiple 4 ema sma', inputs: [kind('EMA'), length(20, 'First', 'a'), length(50, 'Second', 'b'), length(100, 'Third', 'c'), length(200, 'Fourth', 'd'), source()],
    lines: [{name: 'First', ink: 'accent'}, {name: 'Second', ink: 'signal'}, {name: 'Third', ink: 'tc'}, {name: 'Fourth', ink: 'bc'}],
    make: p => { const of = Sources[p.source], all = ['a', 'b', 'c', 'd'].map(k => average(p, n(p, k))); return (b, keep) => all.map(f => f(of(b), keep)); }},

  // ───── Trend ─────
  supertrend: {name: 'Supertrend', group: 'Trend', what: 'A green line under the price in an uptrend, red above it in a downtrend', inputs: [length(10, 'ATR length'), factor(3, 'Distance (× ATR)')], lines: [{name: 'Uptrend', ink: 'up', width: 2}, {name: 'Downtrend', ink: 'down', width: 2}],
    make: p => {
      const range = atr(n(p)), f = n(p, 'factor');
      let hi = NaN, lo = NaN, close = NaN, up = false;
      return (b, keep) => {
        const a = range(b, keep);
        if (a !== a) { if (keep) close = b[4]; return [NaN, NaN]; }
        const first = hi !== hi;
        let top = middle(b) + f * a, bottom = middle(b) - f * a;
        if (!first) { if (!(bottom > lo || close < lo)) bottom = lo; if (!(top < hi || close > hi)) top = hi; }
        const rising = first ? false : up ? b[4] >= bottom : b[4] > top;
        if (keep) { hi = top; lo = bottom; close = b[4]; up = rising; }
        return rising ? [bottom, NaN] : [NaN, top];
      };
    }},
  psar: {name: 'Parabolic SAR', short: 'SAR', group: 'Trend', what: 'Dots that follow the price and change sides when the trend turns', also: 'stop and reverse', inputs: [{key: 'start', label: 'Start', value: 0.02, min: 0.001, max: 1, step: 0.01}, {key: 'step', label: 'Step', value: 0.02, min: 0.001, max: 1, step: 0.01}, {key: 'most', label: 'Highest', value: 0.2, min: 0.01, max: 1, step: 0.05}], lines: [{name: 'SAR', ink: 'tc', as: 'dots'}],
    make: p => {
      let s = {n: 0, sar: 0, far: 0, speed: 0, long: true, a: null as Bar | null, z: null as Bar | null};   // a: the candle before, z: the one before that
      return (b, keep) => {
        let {n: i, sar, far, speed, long, a, z} = s, out = NaN;
        if (a) {
          let turned = false;
          if (i === 1) { long = b[4] > a[4]; far = long ? b[2] : b[3]; sar = long ? a[3] : a[2]; speed = p.start as number; turned = true; }
          sar += speed * (far - sar);
          if (long ? sar > b[3] : sar < b[2]) { sar = long ? Math.max(b[2], far) : Math.min(b[3], far); long = !long; far = long ? b[2] : b[3]; speed = p.start as number; turned = true; }
          if (!turned && (long ? b[2] > far : b[3] < far)) { far = long ? b[2] : b[3]; speed = Math.min(speed + (p.step as number), p.most as number); }
          sar = long ? Math.min(sar, a[3], z ? z[3] : Infinity) : Math.max(sar, a[2], z ? z[2] : -Infinity);
          out = sar;
        }
        if (keep) s = {n: i + 1, sar, far, speed, long, a: b, z: a};
        return [out];
      };
    }},
  ichimoku: {name: 'Ichimoku cloud', short: 'Ichimoku', group: 'Trend', what: 'Two lines and a cloud drawn ahead of the price', also: 'kumo tenkan kijun', inputs: [length(9, 'Conversion'), length(26, 'Base', 'base'), length(52, 'Slow span', 'slow'), length(26, 'Shift', 'shift')],
    lines: [{name: 'Conversion', ink: 'tc'}, {name: 'Base', ink: 'down'}, {name: 'Lagging', ink: 'dim', width: 1, shift: p => 1 - n(p, 'shift')}, {name: 'Span A', ink: 'up', width: 1, shift: p => n(p, 'shift') - 1}, {name: 'Span B', ink: 'down', width: 1, shift: p => n(p, 'shift') - 1}], fills: [{of: [3, 4], turn: true}],
    make: p => { const mid = (k: number) => { const h = highest(k), l = lowest(k); return (b: Bar, keep: boolean) => (h(b[2], keep) + l(b[3], keep)) / 2; }, c = mid(n(p)), base = mid(n(p, 'base')), slow = mid(n(p, 'slow')); return (b, keep) => { const x = c(b, keep), y = base(b, keep); return [x, y, b[4], (x + y) / 2, slow(b, keep)]; }; }},
  alligator: {name: 'Williams Alligator', short: 'Alligator', group: 'Trend', what: 'Three slow averages moved forward', inputs: [length(13, 'Jaw'), length(8, 'Teeth', 'teeth'), length(5, 'Lips', 'lips'), length(8, 'Jaw shift', 'jawShift'), length(5, 'Teeth shift', 'teethShift'), length(3, 'Lips shift', 'lipsShift')],
    lines: [{name: 'Jaw', ink: 'tc', shift: p => n(p, 'jawShift')}, {name: 'Teeth', ink: 'down', shift: p => n(p, 'teethShift')}, {name: 'Lips', ink: 'up', shift: p => n(p, 'lipsShift')}],
    make: p => { const all = [rma(n(p)), rma(n(p, 'teeth')), rma(n(p, 'lips'))]; return (b, keep) => all.map(f => f(middle(b), keep)); }},
  chandelier: {name: 'Chandelier exit', short: 'Chandelier', group: 'Trend', what: 'Trailing stops, a number of ATRs from the last high and low', also: 'trailing stop atr', inputs: [length(22), factor(3, 'Distance (× ATR)')], lines: [{name: 'Stop of a long', ink: 'up'}, {name: 'Stop of a short', ink: 'down'}],
    make: p => { const h = highest(n(p)), l = lowest(n(p)), range = atr(n(p)), f = n(p, 'factor'); return (b, keep) => { const a = range(b, keep) * f; return [h(b[2], keep) - a, l(b[3], keep) + a]; }; }},
  adx: {name: 'Average directional index (ADX)', short: 'ADX', group: 'Trend', pane: true, what: 'How strong the trend is, with its up and down side', also: 'dmi di directional movement', inputs: [length(14, 'ADX smoothing', 'smoothing'), length(14, 'DI length'), {key: 'level', label: 'Line at', value: 25, min: 0, max: 100, step: 1}], lines: [{name: 'ADX', ink: 'signal', width: 2}, {name: '+DI', ink: 'up', width: 1}, {name: '−DI', ink: 'down', width: 1}], levels: p => [n(p, 'level')],
    make: p => {
      const tr = trueRange(), range = rma(n(p)), plus = rma(n(p)), minus = rma(n(p)), end = rma(n(p, 'smoothing')), dh = change(), dl = change();
      return (b, keep) => {
        const up = dh(b[2], keep), down = -dl(b[3], keep), t = range(tr(b, keep), keep), u = plus(up > down && up > 0 ? up : 0, keep), d = minus(down > up && down > 0 ? down : 0, keep), x = t ? 100 * u / t : t === 0 ? 0 : NaN, y = t ? 100 * d / t : t === 0 ? 0 : NaN;
        return [end(x !== x ? NaN : x + y ? 100 * Math.abs(x - y) / (x + y) : 0, keep), x, y];
      };
    }},
  aroon: {name: 'Aroon', group: 'Trend', pane: true, what: 'How long ago the last high and the last low were', inputs: [length(14)], lines: [{name: 'Up', ink: 'up'}, {name: 'Down', ink: 'down'}], levels: () => [30, 70], digits: 1,
    make: p => { const k = n(p), far = (better: (a: number, b: number) => boolean) => over(k + 1, w => { let m = 0; for (let i = 1; i <= k; i++) if (better(w.at(i), w.at(m))) m = i; return 100 * (k - m) / k; }), up = far((a, b) => a > b), down = far((a, b) => a < b); return (b, keep) => [up(b[2], keep), down(b[3], keep)]; }},
  vortex: {name: 'Vortex', group: 'Trend', pane: true, what: 'Two lines that cross when the trend turns', inputs: [length(14, 'Length', 'length', 2)], lines: [{name: 'VI+', ink: 'up'}, {name: 'VI−', ink: 'down'}], levels: () => [1], digits: 3,
    make: p => { const tr = trueRange(), all = sum(n(p)), plus = sum(n(p)), minus = sum(n(p)), h = ago(1), l = ago(1); return (b, keep) => { const oh = h(b[2], keep), ol = l(b[3], keep), r = tr(b, keep), t = all(oh !== oh ? NaN : r, keep), u = plus(Math.abs(b[2] - ol), keep), d = minus(Math.abs(b[3] - oh), keep); return [t ? u / t : NaN, t ? d / t : NaN]; }; }},

  // ───── Bands and channels ─────
  bollinger: {name: 'Bollinger Bands', short: 'BB', group: 'Bands and channels', what: 'An average with bands that widen when prices move more', inputs: [length(20), factor(2), kind('SMA'), source()], lines: [{name: 'Middle', ink: 'accent', width: 1}, {name: 'Upper', ink: 'tc', width: 1}, {name: 'Lower', ink: 'tc', width: 1}], fills: [{of: [1, 2]}],
    make: p => { const of = Sources[p.source], a = average(p, n(p)), d = deviation(n(p)); return (b, keep) => { const m = a(of(b), keep), w = d(of(b), keep) * n(p, 'factor'); return [m, m + w, m - w]; }; }},
  keltner: {name: 'Keltner Channels', short: 'KC', group: 'Bands and channels', what: 'An average with bands a number of ATRs away', inputs: [length(20), factor(2, 'Width (× ATR)'), length(10, 'ATR length', 'atr'), kind('EMA'), source()], lines: [{name: 'Middle', ink: 'signal', width: 1}, {name: 'Upper', ink: 'bc', width: 1}, {name: 'Lower', ink: 'bc', width: 1}], fills: [{of: [1, 2]}],
    make: p => { const of = Sources[p.source], a = average(p, n(p)), r = atr(n(p, 'atr')); return (b, keep) => { const m = a(of(b), keep), w = r(b, keep) * n(p, 'factor'); return [m, m + w, m - w]; }; }},
  donchian: {name: 'Donchian Channels', short: 'DC', group: 'Bands and channels', what: 'The highest high and lowest low of the last candles', also: 'breakout turtle', inputs: [length(20)], lines: [{name: 'Middle', ink: 'accent', width: 1}, {name: 'Upper', ink: 'tc', width: 1}, {name: 'Lower', ink: 'tc', width: 1}], fills: [{of: [1, 2]}],
    make: p => { const h = highest(n(p)), l = lowest(n(p)); return (b, keep) => { const x = h(b[2], keep), y = l(b[3], keep); return [(x + y) / 2, x, y]; }; }},
  envelope: {name: 'Envelope', short: 'Env', group: 'Bands and channels', what: 'An average with bands a fixed percentage away', inputs: [length(20), factor(1, 'Width (%)', 'factor', 50), kind('SMA'), source()], lines: [{name: 'Middle', ink: 'accent', width: 1}, {name: 'Upper', ink: 'up', width: 1}, {name: 'Lower', ink: 'down', width: 1}], fills: [{of: [1, 2]}],
    make: p => { const of = Sources[p.source], a = average(p, n(p)), w = n(p, 'factor') / 100; return (b, keep) => { const m = a(of(b), keep); return [m, m * (1 + w), m * (1 - w)]; }; }},

  // ───── Levels ─────
  vwap: {name: 'VWAP', group: 'Levels', what: 'The average price of everything traded since the start of the day', also: 'volume weighted average price', inputs: [period('day', 'Starts again every'), {key: 'factor', label: 'Bands (× deviation, 0 = none)', value: 0, min: 0, max: 10, step: 0.5}, source('hlc3')], lines: [{name: 'VWAP', ink: 'tc', width: 2}, {name: 'Upper', ink: 'up', width: 1}, {name: 'Lower', ink: 'up', width: 1}], fills: [{of: [1, 2]}], restart: p => p.period as string, problem: needsLonger,
    make: (p, {frame}) => {
      const of = Sources[p.source], none = !!needsLonger(p, frame), f = n(p, 'factor');
      let id = -1, pv = 0, vol = 0, sq = 0;
      return (b, keep) => {
        if (none) return [NaN, NaN, NaN];
        const own = periodOf(b[0], p.period as string), x = of(b), fresh = own !== id, a = (fresh ? 0 : pv) + x * b[5], v = (fresh ? 0 : vol) + b[5], q = (fresh ? 0 : sq) + x * x * b[5];
        if (keep) { id = own; pv = a; vol = v; sq = q; }
        const m = v ? a / v : x, w = f && v ? f * Math.sqrt(Math.max(0, q / v - m * m)) : NaN;
        return [m, m + w, m - w];
      };
    }},
  pivots: {name: 'Pivot points', short: 'Pivots', group: 'Levels', what: 'A pivot with three resistances and three supports', also: 'support resistance camarilla fibonacci woodie r1 s1', inputs: [{key: 'type', label: 'Kind', value: 'Standard', options: Object.keys(Pivots).map(k => [k, k])}, period('day')],
    lines: [{name: 'P', ink: 'signal'}, {name: 'R1', ink: 'down'}, {name: 'S1', ink: 'up'}, {name: 'R2', ink: 'down'}, {name: 'S2', ink: 'up'}, {name: 'R3', ink: 'down'}, {name: 'S3', ink: 'up'}].map(l => ({...l, as: 'level', width: 1}) as Line), restart: p => p.period as string, problem: needsLonger,
    make: (p, {frame, pivot}) => { const old = before(p.period as string, pivot), of = Pivots[p.type], none = !!needsLonger(p, frame), empty = Array<number>(7).fill(NaN); return (b, keep) => { const o = old(b, keep); return o && !none ? of(o) : empty; }; }},
  previous: {name: 'Previous high, low and close', short: 'Previous', group: 'Levels', what: 'Where the last day, week or month turned and ended', also: 'pdh pdl pdc yesterday day', inputs: [period('day')], lines: [{name: 'High', ink: 'up', as: 'level'}, {name: 'Low', ink: 'down', as: 'level'}, {name: 'Close', ink: 'dim', as: 'level', dash: 1}], restart: p => p.period as string, problem: needsLonger,
    make: (p, {frame, pivot}) => { const old = before(p.period as string, pivot), none = !!needsLonger(p, frame); return (b, keep) => { const o = old(b, keep); return o && !none ? [o[1], o[2], o[3]] : [NaN, NaN, NaN]; }; }},
  opening: {name: 'Opening range', short: 'Opening', group: 'Levels', what: 'The high and low of the first minutes of the day', also: 'orb breakout first 15 minutes', inputs: [{key: 'minutes', label: 'First', value: '15', options: [['5', '5 minutes'], ['15', '15 minutes'], ['30', '30 minutes'], ['60', '1 hour']]}], lines: [{name: 'High', ink: 'up', as: 'level'}, {name: 'Low', ink: 'down', as: 'level'}], fills: [{of: [0, 1]}], restart: () => 'day', problem: (p, frame) => (frame > +p.minutes ? 'needs a shorter timeframe' : ''),
    make: (p, {frame}) => {
      const end = 555 + +p.minutes, none = frame > +p.minutes;
      let id = -1, h = NaN, l = NaN;
      return (b, keep) => {
        if (none) return [NaN, NaN];
        const day = dayOf(b[0]), m = Math.floor(b[0] % 86400 / 60), fresh = day !== id, inside = m < end;
        const x = fresh ? (inside ? b[2] : NaN) : inside ? Math.max(h, b[2]) : h, y = fresh ? (inside ? b[3] : NaN) : inside ? Math.min(l, b[3]) : l;
        if (keep) { id = day; h = x; l = y; }
        return m + frame >= end ? [x, y] : [NaN, NaN];       // it counts once the time is over
      };
    }},
  fractals: {name: 'Williams Fractals', short: 'Fractals', group: 'Levels', what: 'Marks turning points: a high or low beyond the candles on both sides', also: 'swing high low', inputs: [length(2, 'Candles on each side', 'length', 1)], lines: [{name: 'High', ink: 'down', as: 'above', shift: p => -n(p)}, {name: 'Low', ink: 'up', as: 'below', shift: p => -n(p)}],
    make: p => { const k = n(p), turn = (d: number) => over(2 * k + 1, w => { const v = w.at(k); for (let i = 0; i <= 2 * k; i++) if (i !== k && (v - w.at(i)) * d <= 0) return NaN; return v; }), h = turn(1), l = turn(-1); return (b, keep) => [h(b[2], keep), l(b[3], keep)]; }},

  // ───── Momentum ─────
  rsi: {name: 'Relative strength index (RSI)', short: 'RSI', group: 'Momentum', pane: true, what: 'How strong the rises are against the falls, from 0 to 100', inputs: [length(14, 'Length', 'length', 2), ...band(30, 70), source()], lines: [{name: 'RSI', ink: 'bc'}], levels: bounds, digits: 1,
    make: p => { const of = Sources[p.source], r = rsi(n(p)); return (b, keep) => [r(of(b), keep)]; }},
  macd: {name: 'MACD', group: 'Momentum', pane: true, what: 'The distance between a quick and a slow average, and its own average', also: 'moving average convergence divergence', inputs: [length(12, 'Quick'), length(26, 'Slow', 'slow'), length(9, 'Signal', 'signal'), kind('EMA'), source()], lines: [{name: 'MACD', ink: 'tc'}, {name: 'Signal', ink: 'accent'}, {name: 'Difference', ink: 'dim', as: 'bars'}],
    make: p => { const of = Sources[p.source], a = average(p, n(p)), s = average(p, n(p, 'slow')), g = average(p, n(p, 'signal')); return (b, keep) => { const m = a(of(b), keep) - s(of(b), keep), x = g(m, keep); return [m, x, m - x]; }; }},
  stoch: {name: 'Stochastic', short: 'Stoch', group: 'Momentum', pane: true, what: 'Where the close is between the last high and low', inputs: [length(14, '%K length'), length(1, '%K smoothing', 'k'), length(3, '%D smoothing', 'd'), ...band(20, 80)], lines: [{name: '%K', ink: 'tc'}, {name: '%D', ink: 'accent'}], levels: ends, digits: 1,
    make: p => { const s = stoch(n(p)), k = sma(n(p, 'k')), d = sma(n(p, 'd')); return (b, keep) => { const x = k(s(b[4], b[2], b[3], keep), keep); return [x, d(x, keep)]; }; }},
  stochrsi: {name: 'Stochastic RSI', short: 'Stoch RSI', group: 'Momentum', pane: true, what: 'The stochastic of the RSI, quicker than either', inputs: [length(14, 'RSI length', 'rsi', 2), length(14, 'Stochastic length'), length(3, '%K smoothing', 'k'), length(3, '%D smoothing', 'd'), ...band(20, 80)], lines: [{name: '%K', ink: 'tc'}, {name: '%D', ink: 'accent'}], levels: ends, digits: 1,
    make: p => { const r = rsi(n(p, 'rsi')), s = stoch(n(p)), k = sma(n(p, 'k')), d = sma(n(p, 'd')); return (b, keep) => { const v = r(b[4], keep), x = k(s(v, v, v, keep), keep); return [x, d(x, keep)]; }; }},
  cci: {name: 'Commodity channel index (CCI)', short: 'CCI', group: 'Momentum', pane: true, what: 'How far the price is from its usual place', inputs: [length(20, 'Length', 'length', 2), ...band(-100, 100, -500, 500), source('hlc3')], lines: [{name: 'CCI', ink: 'tc'}], levels: bounds, digits: 1,
    make: p => { const of = Sources[p.source], f = over(n(p), w => { const m = mean(w); let d = 0; for (let k = 0; k < w.n; k++) d += Math.abs(w.at(k) - m); return d ? (w.at(0) - m) / (0.015 * d / w.n) : 0; }); return (b, keep) => [f(of(b), keep)]; }},
  willr: {name: 'Williams %R', short: '%R', group: 'Momentum', pane: true, what: 'How far the close is below the last high, from 0 to −100', also: 'percent range', inputs: [length(14), ...band(-80, -20, -100, 0)], lines: [{name: '%R', ink: 'bc'}], levels: ends, digits: 1,
    make: p => { const s = stoch(n(p)); return (b, keep) => [s(b[4], b[2], b[3], keep) - 100]; }},
  roc: {name: 'Rate of change (ROC)', short: 'ROC', group: 'Momentum', pane: true, what: 'The change over the last candles in %', inputs: [length(9), source()], lines: [{name: 'ROC', ink: 'tc'}], levels: zero,
    make: p => { const of = Sources[p.source], old = ago(n(p)); return (b, keep) => { const o = old(of(b), keep); return [100 * (of(b) - o) / o]; }; }},
  momentum: {name: 'Momentum', short: 'Mom', group: 'Momentum', pane: true, what: 'The change over the last candles in rupees', inputs: [length(10), source()], lines: [{name: 'Momentum', ink: 'tc'}], levels: zero,
    make: p => { const of = Sources[p.source], d = change(n(p)); return (b, keep) => [d(of(b), keep)]; }},
  ao: {name: 'Awesome oscillator', short: 'AO', group: 'Momentum', pane: true, what: 'A quick against a slow average, as bars', inputs: [length(5, 'Quick'), length(34, 'Slow', 'slow')], lines: [{name: 'AO', ink: 'dim', as: 'turns'}],
    make: p => { const a = sma(n(p)), s = sma(n(p, 'slow')); return (b, keep) => [a(middle(b), keep) - s(middle(b), keep)]; }},
  uo: {name: 'Ultimate oscillator', short: 'UO', group: 'Momentum', pane: true, what: 'Buying pressure over three lengths at once', inputs: [length(7, 'Quick'), length(14, 'Middle', 'mid'), length(28, 'Slow', 'slow'), ...band(30, 70)], lines: [{name: 'UO', ink: 'bc'}], levels: ends, digits: 1,
    make: p => {
      const c = ago(1), all = [n(p), n(p, 'mid'), n(p, 'slow')].map(k => [sum(k), sum(k)] as const);
      return (b, keep) => { const o = c(b[4], keep), low = Math.min(b[3], o), high = Math.max(b[2], o), [x, y, z] = all.map(([bp, tr]) => { const u = bp(o !== o ? NaN : b[4] - low, keep), t = tr(o !== o ? NaN : high - low, keep); return t ? u / t : t === 0 ? 0 : NaN; }); return [100 * (4 * x + 2 * y + z) / 7]; };
    }},
  tsi: {name: 'True strength index (TSI)', short: 'TSI', group: 'Momentum', pane: true, what: 'Momentum smoothed twice, with a signal line', inputs: [length(25, 'Slow'), length(13, 'Quick', 'quick'), length(13, 'Signal', 'signal')], lines: [{name: 'TSI', ink: 'tc'}, {name: 'Signal', ink: 'accent'}], levels: zero,
    make: p => { const d = change(), a = ema(n(p)), b2 = ema(n(p, 'quick')), c = ema(n(p)), e = ema(n(p, 'quick')), g = ema(n(p, 'signal')); return (b, keep) => { const x = d(b[4], keep), u = b2(a(x, keep), keep), v = e(c(Math.abs(x), keep), keep), t = v ? 100 * u / v : v === 0 ? 0 : NaN; return [t, g(t, keep)]; }; }},
  trix: {name: 'TRIX', group: 'Momentum', pane: true, what: 'The change of an average smoothed three times', inputs: [length(18)], lines: [{name: 'TRIX', ink: 'down'}], levels: zero,
    make: p => { const a = ema(n(p)), b2 = ema(n(p)), c = ema(n(p)), d = change(); return (b, keep) => [10000 * d(c(b2(a(Math.log(b[4]), keep), keep), keep), keep)]; }},

  // ───── Volatility ─────
  atr: {name: 'Average true range (ATR)', short: 'ATR', group: 'Volatility', pane: true, what: 'How far a candle usually moves, in rupees', inputs: [length(14)], lines: [{name: 'ATR', ink: 'down'}], make: single(p => atr(n(p)))},
  percentb: {name: 'Bollinger %B', short: '%B', group: 'Volatility', pane: true, what: 'Where the price is between the Bollinger Bands: 0 is the lower, 1 the upper', inputs: [length(20, 'Length', 'length', 2), factor(2), source()], lines: [{name: '%B', ink: 'tc'}], levels: () => [1, 0.5, 0],
    make: p => { const of = Sources[p.source], a = sma(n(p)), d = deviation(n(p)); return (b, keep) => { const m = a(of(b), keep), w = d(of(b), keep) * n(p, 'factor'); return [w ? (of(b) - m + w) / (2 * w) : w === 0 ? 0.5 : NaN]; }; }},
  bandwidth: {name: 'Bollinger BandWidth', short: 'BBW', group: 'Volatility', pane: true, what: 'How wide the Bollinger Bands are, in %. Low before big moves', also: 'squeeze', inputs: [length(20, 'Length', 'length', 2), factor(2), source()], lines: [{name: 'BandWidth', ink: 'tc'}],
    make: p => { const of = Sources[p.source], a = sma(n(p)), d = deviation(n(p)); return (b, keep) => { const m = a(of(b), keep); return [200 * d(of(b), keep) * n(p, 'factor') / m]; }; }},
  deviation: {name: 'Standard deviation', short: 'StdDev', group: 'Volatility', pane: true, what: 'How much prices spread around their average', inputs: [length(20, 'Length', 'length', 2), source()], lines: [{name: 'Deviation', ink: 'signal'}],
    make: p => { const of = Sources[p.source], d = deviation(n(p)); return (b, keep) => [d(of(b), keep)]; }},
  chop: {name: 'Choppiness index', short: 'CHOP', group: 'Volatility', pane: true, what: 'High when the price goes sideways, low in a trend', inputs: [length(14, 'Length', 'length', 2), {key: 'low', label: 'Lower line', value: 38.2, min: 0, max: 100, step: 0.1}, {key: 'high', label: 'Upper line', value: 61.8, min: 0, max: 100, step: 0.1}], lines: [{name: 'CHOP', ink: 'tc'}], levels: ends, digits: 1,
    make: p => { const k = n(p), tr = trueRange(), s = sum(k), h = highest(k), l = lowest(k); return (b, keep) => { const t = s(tr(b, keep), keep), r = h(b[2], keep) - l(b[3], keep); return [r ? 100 * Math.log10(t / r) / Math.log10(k) : NaN]; }; }},

  // ───── Volume ─────
  relvol: {name: 'Relative volume', short: 'RVol', group: 'Volume', pane: true, what: 'Each candle’s volume against the average. 2 means twice the usual', also: 'rvol average volume', inputs: [length(20)], lines: [{name: 'Volume ÷ average', ink: 'tc', as: 'volume'}], levels: () => [1],
    make: p => { const a = sma(n(p)); return (b, keep) => { const m = a(b[5], keep); return [m ? b[5] / m : NaN]; }; }},
  obv: {name: 'On-balance volume (OBV)', short: 'OBV', group: 'Volume', pane: true, what: 'Adds the volume of rising candles and takes off that of falling ones', inputs: [], lines: [{name: 'OBV', ink: 'tc'}], big: true,
    make: () => { const d = change(), t = total(); return (b, keep) => { const x = d(b[4], keep); return [t(x !== x ? 0 : Math.sign(x) * b[5], keep)]; }; }},
  ad: {name: 'Accumulation and distribution', short: 'A/D', group: 'Volume', pane: true, what: 'Adds volume by where each candle closes in its range', also: 'adl', inputs: [], lines: [{name: 'A/D', ink: 'signal'}], big: true,
    make: () => { const t = total(); return (b, keep) => [t(flow(b), keep)]; }},
  cmf: {name: 'Chaikin money flow (CMF)', short: 'CMF', group: 'Volume', pane: true, what: 'Above zero when candles with volume close near their highs', inputs: [length(20)], lines: [{name: 'CMF', ink: 'up'}], levels: zero,
    make: p => { const f = sum(n(p)), v = sum(n(p)); return (b, keep) => { const x = f(flow(b), keep), y = v(b[5], keep); return [y ? x / y : NaN]; }; }},
  mfi: {name: 'Money flow index (MFI)', short: 'MFI', group: 'Volume', pane: true, what: 'An RSI that also counts volume', inputs: [length(14), ...band(20, 80)], lines: [{name: 'MFI', ink: 'bc'}], levels: ends, digits: 1,
    make: p => { const d = change(), up = sum(n(p)), down = sum(n(p)); return (b, keep) => { const t = typical(b), x = d(t, keep), u = up(x !== x ? NaN : x > 0 ? t * b[5] : 0, keep), w = down(x !== x ? NaN : x < 0 ? t * b[5] : 0, keep); return [u !== u ? NaN : w <= 0 ? 100 : 100 - 100 / (1 + u / w)]; }; }},
  volosc: {name: 'Volume oscillator', short: 'Vol Osc', group: 'Volume', pane: true, what: 'A quick against a slow average of the volume, in %', inputs: [length(5, 'Quick'), length(10, 'Slow', 'slow')], lines: [{name: 'Volume oscillator', ink: 'tc'}], levels: zero,
    make: p => { const a = ema(n(p)), s = ema(n(p, 'slow')); return (b, keep) => { const x = a(b[5], keep), y = s(b[5], keep); return [y ? 100 * (x - y) / y : NaN]; }; }},
  force: {name: 'Elder force index', short: 'EFI', group: 'Volume', pane: true, what: 'The size of each move times its volume, smoothed', inputs: [length(13)], lines: [{name: 'EFI', ink: 'down'}], levels: zero, big: true,
    make: p => { const d = change(), a = ema(n(p)); return (b, keep) => [a(d(b[4], keep) * b[5], keep)]; }},
} satisfies Record<string, Study>;
const flow = (b: Bar) => (b[2] === b[3] ? 0 : (2 * b[4] - b[3] - b[2]) / (b[2] - b[3]) * b[5]);

export type StudyId = keyof typeof Studies;
export const StudyIds = Object.keys(Studies) as StudyId[];
export const studyOf = (id: StudyId): Study => Studies[id];
export const startOf = (id: StudyId): Params => Object.fromEntries(studyOf(id).inputs.map(i => [i.key, i.value]));
/** Saved settings, with anything missing or no longer possible put back to its starting value */
export const paramsOf = (id: StudyId, saved: Params = {}): Params => Object.fromEntries(studyOf(id).inputs.map(i => {
  const v = saved[i.key], fine = i.options ? i.options.some(o => o[0] === v) : typeof v === 'number' && v >= i.min! && v <= i.max! && (!i.whole || Number.isInteger(v));
  return [i.key, fine ? v : i.value];
}));

/** An indicator's values over all candles. redo calculates the last candle again after it changed. */
export function calculate(id: StudyId, params: Params, bars: Bar[], around: Around): {lines: Float64Array[]; redo: () => void} {
  const {lines: L, make} = studyOf(id), step = make(params, around), lines = L.map(() => new Float64Array(bars.length)), end = bars.length - 1;
  const put = (i: number, keep: boolean) => { const v = step(bars[i], keep); for (let k = 0; k < lines.length; k++) lines[k][i] = v[k]; };
  for (let i = 0; i < end; i++) put(i, true);
  const redo = () => { if (end >= 0) put(end, false); };
  redo();
  return {lines, redo};
}
