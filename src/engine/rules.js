// The trading rules of the built-in strategies, and the account they are counted in.
function walk(bar, order, pos) {
  const [t, o, h, l, c] = bar;
  const path = h - o < o - l ? [o, h, l, c] : [o, l, h, c];
  let price = null;
  for (const next of path) {
    const gap = price === null;
    let start = gap ? next : price;
    if (order && (next - order.limit) * order.dir <= 0) {
      const fill = gap ? next : order.limit;
      pos = {...order, entry: fill, entry_time: t};
      order = null;
      start = fill;
    }
    if (pos) {
      const d = pos.dir;
      if ((next - pos.stop) * d <= 0) return [order, null, {...pos, exit: (start - pos.stop) * d <= 0 ? start : pos.stop, exit_time: t, reason: 'Stop'}];
      if ((next - pos.target) * d >= 0) return [order, null, {...pos, exit: (start - pos.target) * d >= 0 ? start : pos.target, exit_time: t, reason: 'Target'}];
    }
    price = next;
  }
  return [order, pos, null];
}

// Wilder's RSI on the closes. Returns Map(time -> RSI)
function rsiOf(bars, length) {
  const out = new Map();
  let up = 0, down = 0;
  for (let i = 1; i < bars.length; i++) {
    const change = bars[i][4] - bars[i - 1][4], gain = Math.max(change, 0), loss = Math.max(-change, 0);
    if (i <= length) { up += gain / length; down += loss / length; }
    else { up = (up * (length - 1) + gain) / length; down = (down * (length - 1) + loss) / length; }
    if (i >= length) out.set(bars[i][0], down === 0 ? 100 : up === 0 ? 0 : 100 - 100 / (1 + up / down));
  }
  return out;
}

// The last finished higher-timeframe close and its SMA, as known at the
// close of each 5-minute candle. Bars start at 09:15. Returns Map(time -> {trend, close, sma})
function trendOf(bars, minutes, length) {
  const out = new Map(), closes = [];
  let current = null;              // [day, bar number, latest close] of the bar being built
  for (const [t, , , , close] of bars) {
    const day = Math.floor(t / 86400), m = Math.floor(t % 86400 / 60) - 555, n = Math.floor(m / minutes);
    if (current && (current[0] !== day || current[1] !== n)) closes.push(current[2]);
    current = [day, n, close];
    if (m + 5 >= Math.min((n + 1) * minutes, 375)) { closes.push(close); current = null; }
    let sma = null;
    if (closes.length >= length) {
      sma = 0;
      for (let i = closes.length - length; i < closes.length; i++) sma += closes[i];
      sma /= length;
    }
    const last = closes[closes.length - 1];
    out.set(t, {trend: sma === null ? 0 : Math.sign(last - sma), close: last, sma});
  }
  return out;
}

// Why the direction setting rejects a signal, or ''. s.side is 'long', 'short' or 'both'
const sideSkip = (dir, s) => !s.side || s.side === 'both' || (s.side === 'long') === dir > 0 ? '' : `Skipped, ${s.side}s only`;

// Why the trend filter rejects a signal, or ''. s.trend is the Map from trendOf() or null
function trendSkip(dir, time, s) {
  if (!s.trend) return '';
  const v = s.trend.get(time).trend;
  return v === dir ? '' : v === 0 ? 'Skipped, not enough history for the SMA' : `Skipped, higher timeframe is ${v > 0 ? 'above' : 'below'} its SMA`;
}

// Why the RSI filter rejects a signal, or ''. s.rsi is {low, high, values} or null
function rsiSkip(dir, time, s) {
  if (!s.rsi) return '';
  const {low, high, values} = s.rsi, middle = (low + high) / 2, v = values.get(time);
  const ok = dir > 0 ? v > middle && v < high : v > low && v < middle;
  return ok ? '' : `Skipped, RSI ${v === undefined ? 'nan' : v.toFixed(1)}`;
}

function halfEven(x) {            // rounds halves to the even number
  const f = Math.floor(x), d = x - f;
  return d < 0.5 ? f : d > 0.5 ? f + 1 : f % 2 ? f + 1 : f;
}

function runDay(bars, bottom, top, s) {
  const tidy = x => +(halfEven(x / s.tick) * s.tick).toFixed(4);
  const hhmm = t => new Date(t * 1000).toISOString().slice(11, 16);
  const signals = [], trades = [];
  let order = null, pos = null, waiting = null, before = bars[0][1];
  const makeOrder = (dir, bar, sig) => {
    const [near, far] = dir > 0 ? [top, bottom] : [bottom, top];
    return {dir, signal_time: bar[0], limit: tidy(near), stop: tidy(far * (1 - dir * s.buffer / 100)), target: tidy(near + s.target * (near - far)), sig};
  };
  for (const bar of bars) {
    const clock = hhmm(bar[0]), close = bar[4];
    if (clock >= s.squareOff) {
      if (pos) {
        trades.push({...pos, exit: bar[1], exit_time: bar[0], reason: 'Square-off'});
        signals[pos.sig].result = 'Square-off';
      }
      if (order) signals[order.sig].result = 'Never pulled back';
      break;
    }
    const late = clock >= s.lastEntry;
    if (late) {
      if (order) signals[order.sig].result = `Cancelled at ${s.lastEntry}, not filled`;
      order = waiting = null;
    }
    let closed;
    [order, pos, closed] = walk(bar, order, pos);
    if (closed) {
      trades.push(closed);
      signals[closed.sig].result = closed.reason;
    }
    if (waiting && (close - (waiting.dir > 0 ? top : bottom)) * waiting.dir <= 0) waiting = null;
    const done = trades.length >= s.maxTrades;
    if (done) waiting = null;
    if (waiting && !pos) {
      order = waiting;
      waiting = null;
      signals[order.sig].result = '';
    }
    const d = close > top && top >= before ? 1 : close < bottom && bottom <= before ? -1 : 0;
    before = close;
    if (!d) continue;
    const weak = sideSkip(d, s) || trendSkip(d, bar[0], s) || rsiSkip(d, bar[0], s);
    signals.push({time: bar[0], result: pos ? 'Skipped, already in a trade' : done ? 'Skipped, daily trade limit reached' : late ? `Skipped, after ${s.lastEntry}` : weak});
    if (done || late || weak) continue;
    if (!pos) {
      if (order) signals[order.sig].result = 'Replaced by a new break';
      order = makeOrder(d, bar, signals.length - 1);
    } else if (d !== pos.dir) waiting = makeOrder(d, bar, signals.length - 1);
  }
  return [signals, trades];
}

function runAll(days, barsOf, s) {
  const signals = new Map(), trades = [], status = new Map();
  for (const d of days) {
    let st = d.base;
    if (st === 'Open') st = d.width_pct > s.minWidth && d.width_pct < s.maxWidth ? 'Eligible' : 'Width outside range';
    status.set(d.date, st);
    if (st !== 'Eligible') continue;
    const [sig, trd] = runDay(barsOf(d), d.cpr_bottom, d.cpr_top, s);
    for (const x of sig) signals.set(x.time, x.result);
    for (const t of trd) trades.push({...t, date: d.date, width_pct: d.width_pct, side: t.dir > 0 ? 'Long' : 'Short', points: (t.exit - t.entry) * t.dir});
  }
  return {signals, trades, status};
}

const afterCost = (t, cost) => t.points - t.entry * cost / 100;   // cost of a whole trade, % of price

function summarise(trades, cost = 0) {
  let won = 0, lost = 0, wins = 0, pct = 0;
  for (const t of trades) { const p = afterCost(t, cost); pct += p / t.entry * 100; p > 0 ? (won += p, wins++) : (lost -= p); }
  return {trades: trades.length, win: trades.length ? wins / trades.length * 100 : 0, pf: lost ? won / lost : Infinity, net: won - lost,
    avg: trades.length ? pct / trades.length : 0};     // avg: % of price per trade
}

// One account takes every trade at full leverage on its current balance, whole shares only
function equity(trades, capital, leverage, cost) {
  let balance = capital, peak = capital, lowest = capital, drawdown = 0, losing = 0, streak = 0, paid = 0, stopped = null;
  const after = [];                // balance after each trade
  for (const t of trades) {
    const shares = balance > 0 ? Math.floor(balance * leverage / t.entry + 1e-9) : 0;
    if (shares < 1) { stopped = t.date; break; }
    const costs = shares * t.entry * cost / 100, profit = shares * t.points - costs;
    balance += profit;
    paid += costs;
    peak = Math.max(peak, balance);
    lowest = Math.min(lowest, balance);
    drawdown = Math.max(drawdown, (peak - balance) / peak * 100);
    losing = profit > 0 ? 0 : losing + 1;
    streak = Math.max(streak, losing);
    after.push({date: t.date, shares, profit, balance});
  }
  return {after, final: balance, drawdown, lowest, streak, paid, stopped};
}

// The capital in the stock itself from the first open, valued at each day's last price
function buyAndHold(bars, days, index, capital) {
  const byDay = new Map();
  let final = capital, peak = capital, lowest = capital, drawdown = 0;
  for (const d of days) {
    final = capital * bars[index.get(d.end)][4] / bars[0][1];
    byDay.set(d.date, final);
    peak = Math.max(peak, final);
    lowest = Math.min(lowest, final);
    drawdown = Math.max(drawdown, (peak - final) / peak * 100);
  }
  return {byDay, final, drawdown, lowest, streak: null, paid: null, stopped: null};
}

const Setups = {
  pullback(day, s) {
    const top = day.cpr_top, bottom = day.cpr_bottom, first = [];
    let before = null;
    return bar => {
      const [t, , h, l, c] = bar;
      if (first.length < s.hold) { first.push(bar); before = c; return null; }
      const prev = before;
      before = c;
      if (new Date(first[0][0] * 1000).toISOString().slice(11, 16) !== '09:15') return null;
      if (first[0][1] > top && first.every(b => b[4] > top) && prev > top && l <= top && top < c) return {dir: 1, line: top, onClose: true, targetPct: s.target};
      if (first[0][1] < bottom && first.every(b => b[4] < bottom) && prev < bottom && h >= bottom && bottom > c) return {dir: -1, line: bottom, onClose: true, targetPct: s.target};
      return null;
    };
  },
  breakout(day, s) {
    const top = day.cpr_top, bottom = day.cpr_bottom;
    let before = null;
    return ([, o, , , c]) => {
      const prev = before === null ? o : before;
      before = c;
      const d = c > top && top >= prev ? 1 : c < bottom && bottom <= prev ? -1 : 0;
      return d ? {dir: d, line: (d > 0 ? bottom : top) * (1 - d * s.buffer / 100), minStop: s.minStop, targetPct: s.target} : null;
    };
  },
  fade(day, s) {
    const top = day.cpr_top, bottom = day.cpr_bottom, pivot = day.pivot;
    let before = null;
    return ([, o, h, l, c]) => {
      const prev = before === null ? o : before;
      before = c;
      if (!(bottom < prev && prev < top)) return null;
      if (h >= top && pivot < c && c < top) return {dir: -1, line: h * (1 + s.buffer / 100), level: pivot};
      if (l <= bottom && bottom < c && c < pivot) return {dir: 1, line: l * (1 - s.buffer / 100), level: pivot};
      return null;
    };
  },
  virgin(day, s) {
    let zones = day.zones.filter(z => z[0] <= s.lookback), before = null;   // newest first
    return ([, o, h, l, c]) => {
      const prev = before === null ? o : before;
      before = c;
      const touched = zones.filter(z => l <= z[3] && h >= z[2]);
      zones = zones.filter(z => !touched.includes(z));
      for (const [, date, bottom, top] of touched) {
        const d = prev > top && c > top ? 1 : prev < bottom && c < bottom ? -1 : 0;
        if (d) return {dir: d, line: (d > 0 ? bottom : top) * (1 - d * s.buffer / 100), minStop: s.minStop, targetRisk: s.target, zone: [date, bottom, top]};
      }
      return null;
    };
  },
};

function dayStatus(name, d, s) {
  if (d.base !== 'Open') return d.base;
  if (name === 'breakout') return d.narrower === null ? 'Fewer than 20 earlier days' : d.narrower < s.share ? 'Eligible' : 'CPR not narrow';
  if (name === 'fade') return d.wider === null ? 'Fewer than 20 earlier days' : d.wider < s.share ? 'Eligible' : 'CPR not wide';
  if (name === 'virgin') return d.zones.some(z => z[0] <= s.lookback) ? 'Eligible' : 'No virgin CPR';
  return 'Eligible';
}

function openTrade(setup, bar, tick) {
  const tidy = x => +(halfEven(x / tick) * tick).toFixed(4);
  const d = setup.dir, entry = bar[1];
  let stop = setup.line;
  if (setup.minStop) {
    const far = entry * (1 - d * setup.minStop / 100);
    stop = d > 0 ? Math.min(stop, far) : Math.max(stop, far);
  }
  stop = tidy(stop);
  if ((entry - (setup.onClose ? setup.line : stop)) * d <= 0) return [null, 'Skipped, opened beyond the stop'];
  let target = null;
  if ('level' in setup) target = tidy(setup.level);
  else if (setup.targetPct) target = tidy(entry * (1 + d * setup.targetPct / 100));
  else if (setup.targetRisk) target = tidy(entry + setup.targetRisk * (entry - stop));
  if (target !== null && (target - entry) * d <= 0) return [null, 'Skipped, opened beyond the target'];
  return [{dir: d, entry, entry_time: bar[0], stop, target, line: setup.line, onClose: !!setup.onClose, zone: setup.zone || null}, ''];
}

function runSetupDay(name, day, bars, s) {
  const step = Setups[name](day, s), signals = [], trades = [];
  let setup = null, pos = null, leave = false;
  for (const bar of bars) {
    const clock = new Date(bar[0] * 1000).toISOString().slice(11, 16);
    const finish = (price, reason) => {
      trades.push({...pos, exit: price, exit_time: bar[0], reason});
      signals[pos.sig].result = reason;
      pos = null;
    };
    if (pos && leave) finish(bar[1], 'Stop');
    leave = false;
    if (clock >= s.squareOff) {
      if (pos) finish(bar[1], 'Square-off');
      break;
    }
    if (setup) {
      const last = signals[signals.length - 1];
      if (clock >= s.lastEntry) last.result = `Skipped, after ${s.lastEntry}`;
      else {
        [pos, last.result] = openTrade(setup, bar, s.tick);
        if (pos) Object.assign(pos, {sig: signals.length - 1, signal_time: last.time});
      }
      setup = null;
    }
    if (pos) {
      const d = pos.dir;
      const closed = walk(bar, null, {...pos, stop: pos.onClose ? -d * Infinity : pos.stop, target: pos.target === null ? d * Infinity : pos.target})[2];
      if (closed) finish(closed.exit, closed.reason);
      else if (pos.onClose && (bar[4] - pos.line) * d < 0) leave = true;
    }
    const found = step(bar);
    if (found) {
      const why = pos ? 'Skipped, already in a trade' : trades.length >= s.maxTrades ? 'Skipped, daily trade limit reached' : sideSkip(found.dir, s) || trendSkip(found.dir, bar[0], s) || rsiSkip(found.dir, bar[0], s);
      signals.push({time: bar[0], result: why});
      setup = why ? null : found;
    }
  }
  return [signals, trades];
}

function runStrategy(name, days, barsOf, s) {
  if (name === 'retest') return runAll(days, barsOf, s);
  const signals = new Map(), trades = [], status = new Map();
  for (const d of days) {
    const st = dayStatus(name, d, s);
    status.set(d.date, st);
    if (st !== 'Eligible') continue;
    const [sig, trd] = runSetupDay(name, d, barsOf(d), s);
    for (const x of sig) signals.set(x.time, x.result);
    for (const t of trd) trades.push({...t, date: d.date, width_pct: d.width_pct, side: t.dir > 0 ? 'Long' : 'Short', points: (t.exit - t.entry) * t.dir});
  }
  return {signals, trades, status};
}

// Reading a stock file, and running one strategy on it. Used by the page and by its background workers.
const bytesOf = text => { const s = atob(text), a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; };

// Reads the packed file of one stock
function unpack(buffer) {
  const u = new Uint8Array(buffer), size = new DataView(buffer).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(u.subarray(4, 4 + size))), n = head.n, bars = new Array(n);
  let p = 4 + size;
  const column = () => { const a = new Int32Array(n); for (let i = 0; i < n; i++) a[i] = u[p + i] | u[p + n + i] << 8 | u[p + 2 * n + i] << 16 | u[p + 3 * n + i] << 24; p += 4 * n; return a; };
  const [dt, dO, dh, dl, dc, v] = [column(), column(), column(), column(), column(), column()];
  let t = 0, c = 0;
  for (let i = 0; i < n; i++) {
    t += dt[i];
    const o = c + dO[i];
    c += dc[i];
    bars[i] = [t * 300, o / 100, (Math.max(o, c) + dh[i]) / 100, (Math.min(o, c) - dl[i]) / 100, c / 100, v[i]];
  }
  const index = new Map(bars.map((b, i) => [b[0], i]));
  const days = head.days.map(([date, cpr_bottom, pivot, cpr_top, width_pct, base, narrower, wider, zones, start, end]) =>
    ({date, cpr_bottom, pivot, cpr_top, width_pct, base, narrower, wider, zones, start, end}));
  return {symbol: head.symbol, tick: head.tick, jumps: head.jumps, bars, days, index, barsOf: d => bars.slice(index.get(d.start), index.get(d.end) + 1)};
}
const openStock = async text => unpack(await new Response(new Blob([bytesOf(text)]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());

const rsiFor = (s, length) => { if (s.rsiLength !== length) { s.rsi = rsiOf(s.bars, length); s.rsiLength = length; } return s.rsi; };
const trendFor = (s, minutes, length) => { const key = minutes + '/' + length; if (s.trendKey !== key) { s.trend = trendOf(s.bars, minutes, length); s.trendKey = key; } return s.trend; };

// f: {side, trend: {on, minutes, length}, rsi: {on, length, low, high}}
const runOn = (stock, name, settings, f) => {
  const s = {...settings, tick: stock.tick, side: f.side,
  rsi: f.rsi.on ? {low: f.rsi.low, high: f.rsi.high, values: rsiFor(stock, f.rsi.length)} : null,
  trend: f.trend.on ? trendFor(stock, f.trend.minutes, f.trend.length) : null};
  return runStrategy(name, stock.days, stock.barsOf, s);
};


export {unpack, runOn, rsiOf, rsiFor, trendFor, equity, buyAndHold};
