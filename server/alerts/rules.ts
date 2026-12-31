// When a price alert goes off. Nothing here knows about the database, the network or the clock.
import type {Condition} from './words';
export interface Alert extends Condition {
  id: number; symbol: string;
  /** once: done after the first time. every: again each time the price comes back and reaches the level anew */
  repeat: 'once' | 'every'; note: string;
  /** active: being watched. done: a "once" alert that went off. paused: switched off by hand */
  status: 'active' | 'done' | 'paused';
  /** Ready to go off. An "every" alert waits, not armed, until the price has moved back a little */
  armed: boolean;
  /** Since when it is ready. Only trades after this moment count */
  since: Date; created: Date;
  /** Not watched after this moment. null: until it is deleted */
  expires: Date | null;
}
export interface Hit { price: number; at: Date; late: boolean; /** Of a drawn line, at that moment */ level?: number }

/** How far the price has to move back before an "every" alert can go off again. Without it, a price resting on the level would send dozens. */
export const BACK = 0.002;
export const reached = (a: Pick<Alert, 'direction' | 'level'>, price: number) => (a.direction === 'above' ? price >= a.level : price <= a.level);
const movedBack = (a: Alert, price: number) => (a.direction === 'above' ? price <= a.level * (1 - BACK) : price >= a.level * (1 + BACK));

/** What one trade does to an alert: it goes off, becomes ready again, or nothing */
export function onPrice(a: Alert, price: number, at: Date): 'hit' | 'ready' | null {
  if (a.status !== 'active' || !(price > 0) || at <= a.since) return null;
  if (a.armed) return reached(a, price) ? 'hit' : null;
  return movedBack(a, price) ? 'ready' : null;
}
export interface Minute { timestamp: string; high: number; low: number }
/** level: for a drawn line, its price at a time.
 *  The first one-minute candle that reached the level, for a time nobody was watching. A candle that began before the alert was
 *  ready is left out, because its high or low may be from before. */
export function onMinutes(a: Alert, candles: Minute[], level: (at: Date) => number = () => a.level): Hit | null {
  if (a.status !== 'active' || !a.armed) return null;
  const c = candles.find(c => new Date(c.timestamp) >= a.since && reached({direction: a.direction, level: level(new Date(c.timestamp))}, a.direction === 'above' ? c.high : c.low));
  if (!c) return null;
  const at = new Date(c.timestamp), price = level(at);
  return {price, at, late: true, ...(a.kind === 'line' && {level: price})};
}

const India = 19_800_000;
/** Minutes since midnight in India, the day of the week and the date */
export function indian(now: number) { const d = new Date(now + India); return {minute: d.getUTCHours() * 60 + d.getUTCMinutes(), weekday: d.getUTCDay(), date: d.toISOString().slice(0, 10), clock: d.toISOString().slice(11, 19)}; }
/** From 9:00 to 15:45 on weekdays. On holidays the prices themselves say that the market is closed */
export const marketHours = (now: number) => { const {minute, weekday} = indian(now); return weekday % 6 !== 0 && minute >= 540 && minute < 945; };
