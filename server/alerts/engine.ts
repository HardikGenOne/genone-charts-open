// The alerts engine: asks for prices every 2 seconds, decides which alerts go off, and sends them to the phone.
// It keeps the alerts in memory and writes only what changed, so a small free database is enough.
import type {Market} from '../market';
import type {Event, Store} from './db';
import {type Calendar, dayOf, isWeekday, lineAt, readShape} from './lines';
import {type Candle, crossings, daysNeeded} from './signals';
import {type Alert, type Hit, indian, marketHours, type Minute, onMinutes, onPrice, reached} from './rules';
import {Paper, type Plan} from './paper';
import {type Ask, telegram, TelegramError} from './telegram';
import {type Condition, fill, phrase} from './words';

interface Quote { symbol: string; ltp: number | null; last_trade_timestamp: string | null; stale: boolean }
type Status = 'starting' | 'off' | 'resting' | 'live' | 'stale' | 'waiting' | 'closed' | 'failed';
export interface Options { store: Store; market: () => Market | Promise<Market>; botToken?: () => string | undefined | Promise<string | undefined>; ask?: Ask; now?: () => number; where: 'mac' | 'online'; /** Paper trades to make. Without it there is no paper trading */ plans?: Record<string, Plan[]> }
/** Something wrong with what the page asked for. The text is shown to the person. */
export class Refused extends Error { constructor(message: string, readonly status = 400) { super(message); } }

const Most = 200, Day = 86_400_000, Settle = 20_000, rupees = (x: number) => '₹' + x.toLocaleString('en-IN', {minimumFractionDigits: 2, maximumFractionDigits: 2});
const Same = ['kind', 'level', 'direction', 'minutes', 'length', 'line'] as const, drawn = (a: Condition) => a.shape && `${a.shape.id} ${a.shape.part}`, ist = (t: number) => t / 1000 + 19_800;
const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms)), log = (what: string, e?: unknown) => console.error(`${new Date().toISOString()} ${what}${e ? `: ${(e as Error).message}` : ''}`);
export function wording(e: Event, now = Date.now()) {
  const at = indian(e.at.getTime()), when = `${at.date === indian(now).date ? '' : `${at.date}, `}${at.clock.slice(0, e.late ? 5 : 8)}`;
  return `🔔 ${e.symbol} ${e.what || phrase({...e, kind: 'price', minutes: null, length: null, line: null, shape: null}, true)}\n${e.late ? `It happened at about ${when}, while alerts were interrupted. This message is late.` : `Price ${rupees(e.price)} at ${when}`}${e.note ? `\n${e.note}` : ''}`;
}

export class Engine {
  alerts = new Map<number, Alert>(); events: Event[] = [];
  status: Status = 'starting';
  /** Until when prices have been checked without a gap */
  checked: Date | null = null;
  private chat: string | null = null; private who = ''; private pairing: {code: string; until: number} | null = null;
  private store: Store; private ask: Ask; private now: () => number; private stopped = false;
  private gaps: {from: number; to: number; at: number}[] = []; private kept = 0; private filling = false;
  private outbox: {event?: Event; done?: () => Promise<unknown>; text: string; at: number; tries: number}[] = []; private sending = false;
  private wake = () => {};
  private trouble = 0; private warned = false;
  readonly paper: Paper | null;
  constructor(private o: Options) {
    this.store = o.store; this.ask = o.ask ?? fetch; this.now = o.now ?? Date.now;
    this.paper = o.plans ? new Paper(o.store.db, this.now, m => { this.outbox.push({...m, at: 0, tries: 0}); void this.send(); }, (symbol, from, to) => this.candles(symbol, '1m', from, to), o.plans) : null;
  }

  async load() {
    await this.store.setUp(); await this.paper?.load();
    for (const a of await this.store.alerts()) this.alerts.set(a.id, a);
    this.events = await this.store.events(200);
    this.chat = await this.store.setting('telegram-chat'); this.who = await this.store.setting('telegram-who') ?? '';
    const last = await this.store.setting('checked');
    this.checked = last ? new Date(last) : null; this.start = last ? Date.parse(last) - 900_000 : 0;
  }
  /** Runs until stop(). Never throws: whatever goes wrong is tried again. */
  async run() {
    // Messages an earlier copy of the engine did not get to. It is given a minute, because during a deployment both run for a while
    setTimeout(() => { if (!this.stopped) this.store.unsent().then(list => { for (const event of list) if (!this.outbox.some(x => x.event?.id === event.id)) this.outbox.push({event, text: wording(event, this.now()), at: 0, tries: 0}); }, e => log('Unsent messages could not be read', e)); if (!this.stopped) this.paper?.retell(); }, 60_000);
    while (!this.stopped) {
      const began = Date.now();
      await this.step().catch(e => log('A check failed', e));
      void this.learn(); void this.fill(); void this.study(); void this.paper?.settle().catch(e => log('Paper trades could not be checked', e)); void this.send();
      const {minute} = indian(this.now()), wait = this.status === 'live' || this.status === 'stale' ? 2000 : this.status === 'failed' || this.status === 'waiting' ? 5000 : this.status === 'closed' && minute > 570 && minute < 900 ? 60_000 : 10_000;
      await new Promise<void>(done => { const t = setTimeout(done, Math.max(250, wait - (Date.now() - began))); this.wake = () => { clearTimeout(t); done(); }; });
    }
  }
  stop() { this.stopped = true; }
  private active = () => [...this.alerts.values()].filter(a => a.status === 'active' && !(a.expires && +a.expires <= this.now()));
  /** Watched at every trade, not at the close of a candle */
  private touching = () => this.active().filter(a => a.minutes === null);

  // ───── Drawn lines ─────
  /** Holidays move a sloped line, because the chart has no room for them. They are read from the candles of a stock that is always traded */
  private calendar: Calendar & {date: string; from: number} = {off: new Set(), extra: new Set(), date: '', from: Infinity}; private asked = 0; private failures = 0; private learning = false;
  private lines = () => this.active().filter(a => a.kind === 'line');
  private oldest = (today: number) => Math.max(today - 1000, Math.min(...this.lines().map(a => dayOf(a.shape!.at)), today));
  /** Whether the price of a line is known for today. If the days can't be read for a while, every weekday counts */
  private known = (from = this.oldest(dayOf(ist(this.now())))) => { const today = dayOf(ist(this.now())); return from >= today || this.failures > 2 || (this.calendar.date === indian(this.now()).date && this.calendar.from <= from); };
  async learn() {
    const now = this.now();
    if (this.learning || !this.lines().length || !marketHours(now) || now < this.asked) return;
    const today = dayOf(ist(now)), from = this.oldest(today), date = indian(now).date;
    if (from >= today || (this.calendar.date === date && this.calendar.from <= from)) return;
    this.learning = true;
    try {
      const day = (d: number) => new Date(d * Day).toISOString().slice(0, 10), days = new Set((await this.candles('HDFCBANK', '1h', day(from), date)).map(c => Date.parse(c.session_date) / Day)), off = new Set<number>(), extra = new Set<number>();
      if (!days.size && today - from > 7) throw new Error('there are no candles');
      for (let d = from; d < today; d++) if (isWeekday(d) !== days.has(d)) (days.has(d) ? extra : off).add(d);
      this.calendar = {off, extra, date, from}; this.failures = 0;
    } catch (e) { this.failures++; this.asked = now + (this.failures > 2 ? 60_000 : 10_000); log('The trading days could not be read', e); }
    this.learning = false;
  }
  /** A drawn line as the price it has at a time, so that the rules for prices can be used for it */
  private levelAt = (a: Alert, at: Date | number) => (a.kind === 'line' ? Math.round(lineAt(a.shape!, ist(+at), this.calendar) * 100) / 100 : a.level);

  // ───── Prices ─────
  private async get(path: string, wait = 20_000): Promise<{code: number; body: any}> {
    const {url, token} = await this.o.market();
    if (!url || !token) throw new Refused('not-set-up', 503);
    if (!url.startsWith('https://')) throw new Refused('MARKET_API_BASE_URL must start with https://', 503);
    const r = await this.ask(url.replace(/\/+$/, '') + path, {headers: {authorization: `Bearer ${token}`}, redirect: 'manual', signal: AbortSignal.timeout(wait)});
    return {code: r.status, body: r.ok ? await r.json() : (await r.body?.cancel(), null)};
  }
  /** One look at the prices of every stock with an active alert */
  async step() {
    const now = this.now(), active = this.active(), paper = this.paper?.symbols() ?? [], any = active.length + paper.length;
    if (!any || !marketHours(now)) { this.status = any ? 'closed' : 'resting'; this.trouble = 0; return; }
    let page: {status: Status; quotes: Quote[]} | null = null;
    try {
      const symbols = [...new Set([...active.map(a => a.symbol), ...paper])].sort();
      let r = await this.get(`/v1/quotes?${new URLSearchParams({symbols: symbols.join(',')})}`);
      // One stock the API no longer knows must not silence all the others
      if (r.code === 404 || r.code === 400 || r.code === 422) r = await this.get('/v1/quotes');
      if (Array.isArray(r.body?.quotes)) page = r.body; else throw new Error(`the market data server answered ${r.code}`);
      this.status = page!.status;
    } catch (e) { this.status = e instanceof Refused ? 'off' : 'failed'; if (!this.trouble) log('No prices', e); }
    this.watchFeed(now, active.length, paper.length);
    if (page?.status !== 'live') return;
    await this.paper?.look(page.quotes);
    // A pause since the last look: what happened in it is read from the one-minute candles, once those are complete
    const before = this.checked?.getTime();
    if (before && now - before > 20_000) this.gaps.push({from: before, to: now, at: now + 90_000});
    const quotes = new Map(page.quotes.map(q => [q.symbol, q]));
    for (const a of active) {
      if (a.minutes !== null || (a.kind === 'line' && !this.known())) continue;
      const q = quotes.get(a.symbol);
      if (!q || q.stale || q.ltp === null || !q.last_trade_timestamp) continue;
      const at = new Date(q.last_trade_timestamp), level = this.levelAt(a, at), what = onPrice({...a, level}, q.ltp, at);
      if (what === 'hit') await this.hit(a, {price: q.ltp, at, late: false, level});
      else if (what === 'ready') { a.armed = true; a.since = at; await this.store.ready(a.id, at).catch(e => log('Not saved', e)); }
    }
    this.checked = new Date(now);
    // Saved once a minute, and not past a gap that is still to be read
    if (now - this.kept > 60_000 && !this.gaps.length) { this.kept = now; await this.store.set('checked', this.checked.toISOString()).catch(e => log('Not saved', e)); }
  }
  /** Reads the one-minute candles of a pause and sends what was missed, marked as late */
  async fill() {
    const gap = this.gaps[0];
    if (!gap || this.filling || this.now() < gap.at || (this.lines().length && !this.known())) return;
    this.filling = true;
    try {
      // At most five days back, and from the start of the minute in which the pause began
      const from = Math.floor(Math.max(gap.from, this.now() - 5 * Day) / 60_000) * 60_000, day = (t: number) => indian(t).date;
      for (const symbol of new Set(this.touching().filter(a => a.armed && +a.since < gap.to).map(a => a.symbol))) {
        const candles: Minute[] = await this.candles(symbol, '1m', day(from), day(gap.to + Day));
        const missed = candles.filter(c => Date.parse(c.timestamp) >= from && Date.parse(c.timestamp) <= gap.to);
        for (const a of this.touching()) if (a.symbol === symbol) { const h = onMinutes(a, missed, at => this.levelAt(a, at)); if (h) await this.hit(a, h); }
      }
      this.gaps.shift();
    } catch (e) { log('A pause could not be read yet', e); gap.at = this.now() + 60_000; }
    this.filling = false;
  }
  private async candles(symbol: string, interval: '1m' | '5m' | '1h' | '1d', from: string, to: string): Promise<Candle[]> {
    const all: Candle[] = [], next = (d: string, n: number) => new Date(Date.parse(d) + n * Day).toISOString().slice(0, 10);
    // The API gives a year at most in one question
    for (let a = from; a < to; a = next(a, 360)) for (let cursor = '', n = 0; n < 9; n++) {
      const r = await this.get(`/v1/stocks/${encodeURIComponent(symbol)}/candles?${new URLSearchParams({interval, from: a, to: next(a, 360) < to ? next(a, 360) : to, limit: '10000', ...(cursor && {cursor})})}`, 100_000);
      if (r.code === 404) return all;
      if (!Array.isArray(r.body?.candles)) throw new Error(`the market data server answered ${r.code}`);
      all.push(...r.body.candles);
      if (!(cursor = r.body.next_cursor ?? '')) break;
    }
    return all;
  }

  // ───── Alerts on closed candles ─────
  private books = new Map<string, {from: string; date: string; five: Map<string, Candle>; daily: Candle[]; done: number; next: number; /** The end of the newest candle looked at */ seen: number}>(); private studying = false; private start = 0;
  /** After each 5-minute candle: reads the new candles of the stocks that need them, and looks for crossings since the last time. A
   *  pause needs nothing special, because every candle since the last one looked at is still to come. Older ones are left
   *  alone: the exchange's corrections of the next day could turn them into crossings that never happened. */
  async study() {
    const now = this.now(), all = this.active().filter(a => a.minutes !== null), end = Math.floor((now - Settle) / 300_000) * 300_000;
    for (const s of this.books.keys()) if (!all.some(a => a.symbol === s)) this.books.delete(s);
    if (this.studying || !all.length || !marketHours(now) || (this.lines().length && !this.known())) return;
    this.studying = true;
    const list = [...new Set(all.map(a => a.symbol))], due = list.filter(s => { const b = this.books.get(s); return !b || (now >= b.next && (b.done < end || this.from(s, now) < b.from)); });
    // Two at a time: more would slow the live prices down
    await Promise.all([0, 1].map(async () => { for (let s; (s = due.shift());) await this.studyOne(s, end).catch(e => { log(`The candles of ${s} could not be read`, e); const b = this.books.get(s!); if (b) b.next = this.now() + 15_000; }); }));
    this.studying = false;
  }
  private own = (symbol: string) => this.active().filter(a => a.minutes !== null && a.symbol === symbol);
  /** The first day needed. An alert whose candles were missed for a while needs those too */
  private from = (symbol: string, now: number) => indian(Math.min(...this.own(symbol).map(a => Math.min(now, Math.max(+a.since, this.books.get(symbol)?.seen ?? this.start, now - 10 * Day)) - (a.minutes === 375 ? 12 : daysNeeded(a)) * Day))).date;
  private async studyOne(symbol: string, end: number) {
    if (!this.own(symbol).length) return;                // deleted in the meantime
    const now = this.now(), today = indian(now).date, from = this.from(symbol, now), old = this.books.get(symbol), tomorrow = indian(now + Day).date;
    let b = old;
    if (!b || b.date !== today || from < b.from) {
      const days = Math.max(12, ...this.own(symbol).filter(a => a.minutes === 375).map(a => daysNeeded(a) + 10)), daily = await this.candles(symbol, '1d', indian(now - days * Day).date, tomorrow);
      b = {from, date: today, five: new Map((await this.candles(symbol, '5m', from, tomorrow)).map(c => [c.timestamp, c])), daily, done: old?.done ?? 0, next: 0, seen: old?.seen ?? this.start};
      this.books.set(symbol, b);
    } else for (const c of await this.candles(symbol, '5m', today, tomorrow)) b.five.set(c.timestamp, c);
    // The newest candle can come a little later than its end. A stock without any trade in it is not waited for longer than two minutes
    const {minute} = indian(end), wanted = new Date(end - 300_000);
    if (this.status === 'live' && minute > 555 && minute <= 930 && now - end < 120_000 && ![...b.five.keys()].some(t => +new Date(t) >= +wanted)) { b.next = now + 10_000; return; }
    const five = [...b.five.values()].sort((x, y) => x.timestamp.localeCompare(y.timestamp));
    for (const a of this.own(symbol)) {
      const hits = crossings({...a, since: new Date(Math.max(+a.since, b.seen))}, five, b.daily, (end + 19_800_000) / 1000, this.calendar);
      // After a long pause, one message is enough: the first for "once", the latest for "every time"
      const h = a.repeat === 'once' ? hits[0] : hits[hits.length - 1];
      if (h) await this.hit(a, {...h, late: now - +h.at > 300_000});
    }
    b.done = end;
    b.seen = Math.max(b.seen, ...five.map(c => Date.parse(c.timestamp) + 300_000).filter(t => t <= end));
  }
  private async hit(a: Alert, h: Hit) {
    if (!a.armed || a.status !== 'active') return;
    const at = indian(+h.at), what = phrase({...a, level: h.level ?? a.level}, true), note = fill(a.note, a.symbol, h.price, at.clock.slice(0, h.late || a.minutes !== null ? 5 : 8)), before = {...a};
    if (a.minutes === null) a.armed = false; else { a.since = h.at; a.armed = a.repeat === 'every'; }
    if (a.repeat === 'once') a.status = 'done';
    let event: Event | null;
    try { event = await this.store.hit(before, h, what, note); if (!event) return; }
    catch (e) {
      // The message matters more than the record of it
      log('An alert went off but could not be saved', e);
      event = {id: -this.now() - a.id, alert: a.id, symbol: a.symbol, level: a.level, direction: a.direction, note, what, ...h, sent: null, created: new Date(this.now())};
      void this.later(() => this.store.save(a));
    }
    this.events = [...this.events, event].slice(-200);
    this.outbox.push({event, text: wording(event, this.now()), at: 0, tries: 0});
    void this.send();
  }
  private async later(save: () => Promise<unknown>) { for (let n = 0; n < 20 && !this.stopped; n++) { await sleep(15_000); try { await save(); return; } catch { /* again */ } } }
  /** Says so when alerts can't work because prices stopped in market hours, and when they are back */
  private watchFeed(now: number, active: number, paper = 0) {
    const {minute} = indian(now), fine = this.status === 'live' || this.status === 'closed';
    if (fine) {
      if (this.warned && this.status === 'live') this.outbox.push({text: '✅ Live prices are back, and alerts are working again. Anything missed is being checked.', at: 0, tries: 0});
      this.trouble = 0; if (this.status === 'live') this.warned = false;
    } else if (minute >= 560 && minute < 925) {
      this.trouble ||= now;
      if (now - this.trouble >= 180_000 && !this.warned) { this.warned = true; this.outbox.push({text: `⚠️ Live prices stopped at about ${indian(this.trouble).clock.slice(0, 5)}, so ${paper ? `your ${active ? 'alerts and ' : ''}paper trades are` : active === 1 ? 'your alert is' : `your ${active} alerts are`} not being checked. You will get a message when they are back.`, at: 0, tries: 0}); }
    }
  }

  // ───── Messages ─────
  private async bot() { const token = await this.o.botToken?.(); return token ? telegram(token, this.ask) : null; }
  async send() {
    if (this.sending) return;
    this.sending = true;
    try {
      for (const x of [...this.outbox]) {
        if (x.at > this.now()) continue;
        const bot = this.chat ? await this.bot() : null, drop = () => { this.outbox = this.outbox.filter(y => y !== x); };
        if (!bot || !this.chat) { drop(); continue; }                 // no phone connected: it is on the page only
        try { await bot.send(this.chat, x.text); drop(); await x.done?.().catch(e => log('Not saved', e)); if (x.event) { x.event.sent = new Date(this.now()); if (x.event.id > 0) await this.store.sent(x.event.id).catch(e => log('Not saved', e)); } }
        catch (e) { log('A message was not sent', e); x.at = this.now() + Math.max((e as TelegramError).wait * 1000, Math.min(300_000, 2000 * 2 ** x.tries++)); if (x.tries > 40) drop(); }
      }
    } finally { this.sending = false; }
  }
  /** The link that connects a phone. Pressing Start there sends the code back to the bot, so nobody else can connect theirs. */
  async connect() {
    const bot = await this.bot();
    if (!bot) throw new Refused('The Telegram bot is not set up yet', 503);
    const name = await bot.name(), code = crypto.randomUUID().replaceAll('-', ''), own = this.pairing = {code, until: Date.now() + 600_000};
    void (async () => {
      while (!this.stopped && this.pairing === own && Date.now() < own.until) {
        await sleep(2000);
        const found = await bot.started(code).catch(() => null);
        if (!found || this.pairing !== own) continue;
        this.pairing = null;
        try { await this.store.set('telegram-chat', found.chat); await this.store.set('telegram-who', found.who); } catch (e) { log('The Telegram chat was not saved', e); return; }
        this.chat = found.chat; this.who = found.who;
        this.outbox.push({text: '✅ Connected. Your GenOne Charts price alerts will arrive here.', at: 0, tries: 0}); void this.send();
      }
    })();
    return {link: `https://t.me/${name}?start=${code}`};
  }
  async disconnect() { this.pairing = null; await this.store.set('telegram-chat', null); await this.store.set('telegram-who', null); this.chat = null; this.who = ''; }
  async test() {
    const bot = await this.bot();
    if (!bot || !this.chat) throw new Refused('Connect Telegram first');
    try { await bot.send(this.chat, '🔔 This is a test. Your price alerts will look like this.'); } catch (e) { throw new Refused((e as Error).message, 502); }
  }

  // ───── What the page asks for ─────
  async view() {
    const bot = !!await this.o.botToken?.();
    return {technical: true, lines: true, days: {off: [...this.calendar.off], extra: [...this.calendar.extra]}, alerts: [...this.alerts.values()], events: this.events.slice(-100), engine: {where: this.o.where, status: this.status, checked: this.checked},
      telegram: {ready: bot, connected: bot && !!this.chat, who: this.who}};
  }
  private read(b: any, old?: Alert): Condition & Pick<Alert, 'repeat' | 'note' | 'expires'> {
    const get = (k: keyof Alert, other: unknown = null) => (b[k] !== undefined ? b[k] : old ? old[k] : other), whole = (v: unknown, min: number, max: number) => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
    const kind = get('kind', 'price'), direction = get('direction'), repeat = get('repeat', 'once'), note = String(get('note', '') ?? '').trim(), when = get('expires');
    if (!['price', 'cpr', 'rsi', 'sma', 'line'].includes(kind)) throw new Refused('Choose what the alert is about');
    const minutes = get('minutes'), length = kind === 'rsi' || kind === 'sma' ? get('length') : null, line = kind === 'cpr' ? get('line') : null, shape = kind === 'line' ? readShape(get('shape')) : null, level = kind === 'price' || kind === 'rsi' ? Math.round(+get('level') * 100) / 100 : 0;
    if (kind === 'price' && !(level > 0 && level < 1e7)) throw new Refused('The price must be a number above zero');
    if (kind === 'rsi' && !(level > 0 && level < 100)) throw new Refused('The RSI value must be between 0 and 100');
    if (kind === 'rsi' && !whole(length, 2, 100)) throw new Refused('The RSI length must be 2 to 100');
    if (kind === 'sma' && !whole(length, 2, 200)) throw new Refused('The SMA length must be 2 to 200');
    if (kind === 'cpr' && !['top', 'pivot', 'bottom'].includes(line)) throw new Refused('Choose a line of the CPR');
    if (kind === 'line' && !shape) throw new Refused('Choose a line on the chart');
    if (!((kind === 'price' || kind === 'line') && minutes === null) && !(kind === 'cpr' ? [5, 15, 60] : [5, 15, 60, 375]).includes(minutes)) throw new Refused('Choose the timeframe');
    if (shape && minutes !== null && shape.frame !== minutes) throw new Refused('The line belongs to another timeframe');
    if (direction !== 'above' && direction !== 'below') throw new Refused('Choose whether it should rise or fall');
    if (repeat !== 'once' && repeat !== 'every') throw new Refused('Choose once or every time');
    if (note.length > 500) throw new Refused('The message can have up to 500 letters');
    const expires = when ? new Date(when) : null;
    if (expires && !(b.expires === undefined || (+expires > this.now() && +expires < this.now() + 400 * Day))) throw new Refused('The alert must end in the future, within a year');
    return {kind, level, direction, minutes, length, line, shape, repeat, note, expires};
  }
  /** Refuses an alert that would go off at once, and a stock the prices don't cover. Without an answer the alert is taken as it is. */
  private async sensible(symbol: string, want: Condition) {
    let r;
    try { r = await this.get(`/v1/quotes?${new URLSearchParams({symbols: symbol})}`, 8000); } catch { return; }
    if (r.code === 404 || r.code === 422 || (Array.isArray(r.body?.quotes) && !r.body.quotes.length)) throw new Refused(`There are no live prices for ${symbol}`);
    const q: Quote | undefined = r.body?.quotes?.[0];
    if (want.kind === 'line' && this.known(dayOf(want.shape!.at)) && want.minutes === null && r.body?.status === 'live' && q && !q.stale && q.ltp !== null && reached({direction: want.direction, level: lineAt(want.shape!, ist(this.now()), this.calendar)}, q.ltp)) throw new Refused(`${symbol} is already at ${want.shape!.name}`, 409);
    if (want.kind === 'price' && want.minutes === null && r.body?.status === 'live' && q && !q.stale && q.ltp !== null && reached(want, q.ltp)) throw new Refused(`${symbol} is already at ${rupees(q.ltp)}. Choose a price ${want.direction === 'above' ? 'above' : 'below'} that`, 409);
  }
  private room() { if (this.active().length >= Most) throw new Refused(`There can be up to ${Most} active alerts. Delete or pause some first`); }
  async add(b: any): Promise<Alert> {
    const symbol = String(b.symbol ?? ''), want = this.read(b);
    if (!/^[A-Z0-9&_-]{1,30}$/.test(symbol)) throw new Refused('Choose a stock');
    this.room();
    if (this.active().some(a => a.symbol === symbol && Same.every(k => a[k] === want[k]) && drawn(a) === drawn(want))) throw new Refused('You already have this alert', 409);
    await this.sensible(symbol, want);
    const a = await this.store.add({symbol, ...want, since: new Date(this.now())});
    this.alerts.set(a.id, a);
    this.wake();   // or the first alert would wait for the next look
    return a;
  }
  /** Changes an alert, pauses it, or puts it back on watch. Being changed or switched on makes it ready anew. */
  async change(id: number, b: any): Promise<Alert> {
    const old = this.alerts.get(id);
    if (!old) throw new Refused('This alert is no longer there', 404);
    const want = this.read(b, old), on = b.active ?? (old.status === 'active' || (old.status === 'done' && b.level !== undefined)), moved = Same.some(k => want[k] !== old[k]) || JSON.stringify(want.shape) !== JSON.stringify(old.shape), over = !!old.expires && +old.expires <= this.now(), fresh = on && (moved || over || old.status !== 'active');
    // Switched on again after its last day, without a new one: it has none
    if (fresh && b.expires === undefined && want.expires && +want.expires <= this.now()) want.expires = null;
    if (fresh) { if (old.status !== 'active' || over) this.room(); await this.sensible(old.symbol, want); }
    const news = {...want, ...(fresh ? {status: 'active' as const, armed: true, since: new Date(this.now())} : !on && old.status === 'active' && {status: 'paused' as const})};
    await this.store.save({...old, ...news});
    if (fresh) this.wake();
    return Object.assign(old, news);
  }
  async remove(id: number) { await this.store.remove(id); this.alerts.delete(id); }
}
