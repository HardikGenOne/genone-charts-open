// Paper trades: pretend trades at real live prices. Nothing in here can reach a broker, so no real order is ever placed.
// The alerts engine hands over the prices it reads every 2 seconds, and sends the messages.
import type {Db} from './db';
import {indian} from './rules';

export interface Trade {
  id: number; day: string; symbol: string; side: 'buy' | 'sell'; /** Own money, of which the position is `leverage` times as large */ margin: number; leverage: number; stop_percent: number | null; target_percent: number | null; exit_time: string;
  /** waiting: for the first price of the day. skipped: that price never came */
  status: 'waiting' | 'open' | 'closed' | 'skipped';
  quantity: number | null; entry: number | null; entry_at: Date | null; stop: number | null; target: number | null;
  exit: number | null; exit_at: Date | null; reason: 'stop' | 'target' | 'time' | null; /** Found afterwards, in the one-minute candles */ late: boolean;
  /** Until when its stop and target have been checked without a gap */
  checked: Date | null; told_entry: Date | null; told_exit: Date | null;
}
export type Plan = Pick<Trade, 'symbol' | 'side'> & {stop?: number; target?: number};
export interface Quote { symbol: string; ltp: number | null; last_trade_timestamp: string | null; stale: boolean }
export interface Minute { timestamp: string; open: number; high: number; low: number; close: number }
export interface Message { text: string; done: () => Promise<unknown> }

/** Everything a broker and the state take from a whole trade, in rupees. Worked out from the saved prices each time, so new rates also apply to old trades */
export const Costs = {
  name: 'Indian intraday equity, zero brokerage (rates of December 2026)',
  of(entry: number, exit: number, quantity: number, side: Trade['side']) {
    const buy = (side === 'buy' ? entry : exit) * quantity, sell = (side === 'buy' ? exit : entry) * quantity, both = buy + sell;
    const brokerage = 0, stt = sell * 0.00025, exchange = both * 0.0000307, sebi = both * 0.000001, stamp = buy * 0.00003;
    return brokerage + stt + exchange + sebi + stamp + (brokerage + exchange + sebi) * 0.18;
  },
};
const Margin = 20_000, Leverage = 5, Open = '09:15', LastEntry = '15:00', Exit = '15:10';

const cents = (x: number) => Math.round(x * 100) / 100, time = (day: string, clock: string) => Date.parse(`${day}T${clock}:00+05:30`), clock = (d: Date) => indian(+d).clock;
const rupees = (x: number) => '₹' + x.toLocaleString('en-IN', {minimumFractionDigits: 2, maximumFractionDigits: 2}), signed = (x: number) => (x < 0 ? '−' : '+') + rupees(Math.abs(x));
const up = (t: Trade) => (t.side === 'buy' ? 1 : -1);
export function profit(t: Trade, price: number) {
  const before = cents(up(t) * (price - t.entry!) * t.quantity!), after = cents(before - Costs.of(t.entry!, price, t.quantity!, t.side));
  return {before, after, costs: cents(before - after), percent: after / t.margin * 100};
}
/** What a price does to an open trade. The stop comes first */
export const touched = (t: Trade, price: number): 'stop' | 'target' | null => t.stop !== null && up(t) * (price - t.stop) <= 0 ? 'stop' : t.target !== null && up(t) * (price - t.target) >= 0 ? 'target' : null;
/** The first stop or target in one-minute candles. With both in one candle the stop counts, because their order is unknown */
export function inMinutes(t: Trade, candles: Minute[]): Pick<Trade, 'exit' | 'exit_at' | 'reason'> | null {
  for (const c of candles) {
    const [bad, good] = t.side === 'buy' ? [c.low, c.high] : [c.high, c.low], reason = touched(t, bad) ?? touched(t, good);
    // A candle that opened beyond the level could only be sold at its opening price
    if (reason) return {exit: touched(t, c.open) === reason ? cents(c.open) : reason === 'stop' ? t.stop : t.target, exit_at: new Date(c.timestamp), reason};
  }
  return null;
}

const Tables = [`create table if not exists paper_trades (id integer generated always as identity primary key, day text not null, symbol text not null, side text not null check (side in ('buy', 'sell')), margin float8 not null, leverage float8 not null,
  stop_percent float8, target_percent float8, exit_time text not null, status text not null default 'waiting' check (status in ('waiting', 'open', 'closed', 'skipped')), quantity integer, entry float8, entry_at timestamptz, stop float8, target float8,
  exit float8, exit_at timestamptz, reason text, late boolean not null default false, checked timestamptz, told_entry timestamptz, told_exit timestamptz, created timestamptz not null default now(), unique (day, symbol, side))`];

export class Paper {
  trades: Trade[] = []; prices: Record<string, {price: number; at: string}> = {};
  /** Changes the database has not taken yet. They are kept, so that a stop which was hit stays hit */
  private pending = new Map<number, Partial<Trade>>(); private noticed = new Map<number, number>(); private kept = 0; private settling = false; private next = 0; private warned = ''; private summed = '';
  constructor(private db: Db, private now: () => number, private tell: (m: Message) => void, private minutes: (symbol: string, from: string, to: string) => Promise<Minute[]>, private plans: Record<string, Plan[]>) {}

  async load() {
    for (const t of Tables) await this.db.query(t);
    const today = indian(this.now()).date;
    for (const [day, list] of Object.entries(this.plans)) if (day >= today) for (const p of list) await this.db.query(`insert into paper_trades (day, symbol, side, margin, leverage, stop_percent, target_percent, exit_time) values ($1, $2, $3, $4, $5, $6, $7, $8) on conflict (day, symbol, side) do nothing`, [day, p.symbol, p.side, Margin, Leverage, p.stop ?? null, p.target ?? null, Exit]);
    this.trades = await this.db.query(`select * from paper_trades order by id desc limit 1000`).then(r => r.reverse());
    this.summed = (await this.db.query(`select value from alert_settings where name = 'paper-summary'`))[0]?.value ?? '';
  }
  /** Messages an earlier copy of the engine did not get to */
  retell() { for (const t of this.trades) if (this.now() - +(t.exit_at ?? t.entry_at ?? 0) < 7_200_000) { if (t.entry_at && !t.told_entry) this.say(t, 'entry'); if (t.exit_at && !t.told_exit) this.say(t, 'exit'); } }
  /** The stocks whose prices are needed now */
  symbols() { const {date, clock} = indian(this.now()); return clock < '09:10' ? [] : [...new Set(this.trades.filter(t => t.day === date && (t.status === 'waiting' || t.status === 'open')).map(t => t.symbol))]; }

  /** Live prices */
  async look(quotes: Quote[]) {
    const now = this.now(), {date} = indian(now), found = new Map(quotes.map(q => [q.symbol, q])), save = now - this.kept > 60_000;
    if (save) this.kept = now;
    for (const t of this.trades) {
      if (t.day !== date || (t.status !== 'waiting' && t.status !== 'open')) continue;
      const waiting = this.pending.get(t.id);
      if (waiting) { await this.change(t, waiting); continue; }
      const q = found.get(t.symbol), at = q?.last_trade_timestamp ? new Date(q.last_trade_timestamp) : null;
      if (!q || q.stale || !at || !(q.ltp! > 0)) continue;
      const price = q.ltp!;
      this.prices[t.symbol] = {price, at: at.toISOString()};
      if (t.status === 'waiting') {
        // Only a trade of the market itself, not one of the opening auction before it
        if (+at < time(date, Open) || now >= time(date, LastEntry)) continue;
        const level = (percent: number | null, way: number) => (percent === null ? null : cents(price * (1 + way * up(t) * percent / 100)));
        await this.change(t, {status: 'open', entry: price, entry_at: at, quantity: Math.max(1, Math.floor(t.margin * t.leverage / price)), stop: level(t.stop_percent, -1), target: level(t.target_percent, 1), checked: new Date(now)});
        continue;
      }
      const reason = +at > +t.entry_at! ? touched(t, price) : null, over = now >= time(date, t.exit_time);
      // A pause is read from the candles first, or a stop in it would be missed. See settle()
      if (!this.paused(t)) this.noticed.delete(t.id); else if (!this.noticed.has(t.id)) this.noticed.set(t.id, now);
      if (this.paused(t) && (reason || over) && now - this.noticed.get(t.id)! < 300_000) continue;
      if (reason || over) await this.change(t, {status: 'closed', exit: price, exit_at: over && !reason ? new Date(Math.max(+at, time(date, t.exit_time))) : at, reason: reason ?? 'time'});
      else if (!this.paused(t)) { t.checked = new Date(now); if (save) await this.db.query(`update paper_trades set checked = $2 where id = $1`, [t.id, t.checked.toISOString()]).catch(() => {}); }
    }
  }
  private paused = (t: Trade) => (t.stop !== null || t.target !== null) && this.now() - +t.checked! > 20_000;

  /** What live prices can't do: pauses, trades that were not closed in time, and the summary. Asked for after every look */
  async settle() {
    const now = this.now(), {date, clock} = indian(now);
    if (this.settling) return;
    this.settling = true;
    try {
      for (const t of this.trades) if (t.status === 'waiting' && now >= time(t.day, LastEntry)) await this.change(t, {status: 'skipped'});
      const waiting = this.trades.filter(t => t.day === date && t.status === 'waiting').map(t => t.symbol);
      if (waiting.length && clock >= '09:20' && this.warned !== date) { this.warned = date; this.tell({text: `📝 Paper trading: no live price since 09:15 yet for ${waiting.join(', ')}. ${waiting.length === 1 ? 'It starts' : 'They start'} at the first price that comes.`, done: async () => {}}); }
      if (now >= this.next) for (const t of this.trades) {
        const end = time(t.day, t.exit_time), overdue = now > end + 180_000;
        // A minute's candle is complete a little after its end
        if (t.status !== 'open' || this.pending.has(t.id) || !(overdue || (this.paused(t) && now - +t.checked! > 90_000))) continue;
        this.next = now + 30_000;
        const from = Math.floor(+t.checked! / 60_000) * 60_000, until = Math.min(end, Math.floor((now - 30_000) / 60_000) * 60_000), all = await this.minutes(t.symbol, t.day, new Date(Date.parse(t.day) + 86_400_000).toISOString().slice(0, 10));
        // The minute of the entry itself is left out, because its high or low may be from before
        const list = all.filter(c => Date.parse(c.timestamp) >= from && Date.parse(c.timestamp) > +t.entry_at! && Date.parse(c.timestamp) < until), hit = inMinutes(t, list);
        if (hit) { await this.change(t, {status: 'closed', late: true, ...hit}); continue; }
        if (overdue) {
          const after = all.find(c => Date.parse(c.timestamp) >= end), last = all.filter(c => Date.parse(c.timestamp) < end).pop();
          if (after || last) await this.change(t, {status: 'closed', late: true, reason: 'time', exit: cents(after ? after.open : last!.close), exit_at: new Date(end)});
        } else if (all.some(c => Date.parse(c.timestamp) >= until - 60_000)) t.checked = new Date(now);
      }
      await this.sum(date);
    } finally { this.settling = false; }
  }
  /** Saves a change of state together with the state it came from, so two copies of the engine, during a deployment, can't both do it */
  private async change(t: Trade, to: Partial<Trade>) {
    const names = Object.keys(to) as (keyof Trade)[], values = names.map(n => { const v = to[n]; return v instanceof Date ? v.toISOString() : v; });
    this.pending.set(t.id, to);
    let row: Trade | undefined;
    try {
      row = (await this.db.query(`update paper_trades set ${names.map((n, i) => `${n} = $${i + 3}`).join(', ')} where id = $1 and status = $2 returning *`, [t.id, t.status, ...values]))[0];
      const mine = !!row;
      row ??= (await this.db.query(`select * from paper_trades where id = $1`, [t.id]))[0];
      this.pending.delete(t.id); Object.assign(t, row);
      if (mine) this.say(t, t.status === 'open' ? 'entry' : 'exit');
    } catch (e) { console.error('A paper trade could not be saved yet:', (e as Error).message); }
  }
  private say(t: Trade, what: 'entry' | 'exit') { this.tell({text: what === 'entry' ? entryText(t) : exitText(t), done: () => { t[`told_${what}`] = new Date(this.now()); return this.db.query(`update paper_trades set told_${what} = now() where id = $1`, [t.id]); }}); }
  private async sum(date: string) {
    const list = this.trades.filter(t => t.day === date);
    if (this.summed >= date || !list.length || list.some(t => t.status === 'waiting' || t.status === 'open')) return;
    await this.db.query(`insert into alert_settings (name, value) values ('paper-summary', $1) on conflict (name) do update set value = excluded.value`, [date]);
    this.summed = date;
    this.tell({text: summary(list), done: async () => {}});
  }
  view() { return {trades: this.trades, prices: this.prices, costs: Costs.name, now: new Date(this.now())}; }
}

const act = (t: Trade) => (t.side === 'buy' ? 'BUY' : 'SELL');
export const entryText = (t: Trade) => `📝 Paper trade: ${act(t)} ${t.symbol}\n${t.quantity} shares at ${rupees(t.entry!)}, ${clock(t.entry_at!)}\n${rupees(t.margin)} of own money × ${t.leverage}\n${t.stop !== null ? `Stop ${rupees(t.stop)} · Target ${rupees(t.target!)}\n` : ''}Closes at ${t.exit_time}${t.stop !== null ? ' if neither is hit' : ''}`;
export function exitText(t: Trade) {
  if (t.status === 'skipped') return `📝 Paper trade skipped: ${act(t)} ${t.symbol}\nNo live price came before ${LastEntry}.`;
  const p = profit(t, t.exit!), why = {stop: '🛑 Stop hit', target: '🎯 Target hit', time: '⏰ Closed at the end of the day'}[t.reason!];
  return `${why}: ${t.symbol} paper trade (${act(t)})\n${rupees(t.entry!)} to ${rupees(t.exit!)}, ${clock(t.exit_at!).slice(0, t.late ? 5 : 8)}\nP&L ${signed(p.before)}, after costs ${signed(p.after)} (${p.percent < 0 ? '−' : '+'}${Math.abs(p.percent).toFixed(2)}% of ${rupees(t.margin)})${t.late ? '\nRead from the candles afterwards, because live prices were interrupted.' : ''}`;
}
export function summary(list: Trade[]) {
  const done = list.filter(t => t.status === 'closed').map(t => ({t, ...profit(t, t.exit!)})), sum = (k: 'before' | 'after') => cents(done.reduce((a, x) => a + x[k], 0)), skipped = list.length - done.length;
  return `📊 Paper trading, ${list[0].day}\n${done.map(x => `${x.after > 0 ? '🟢' : '🔴'} ${act(x.t)} ${x.t.symbol} ${signed(x.after)}`).join('\n')}\n\n${done.filter(x => x.after > 0).length} of ${done.length} made money${skipped ? `, ${skipped} skipped` : ''}\nTotal ${signed(sum('before'))}, after costs ${signed(sum('after'))}`;
}
