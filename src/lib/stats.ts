import type {Trade} from '@/engine/rules.js';
import {f1, f2} from './format';

export interface Tally { trades: number; win: number; pf: number; avg: number }
/** Every trade counts as % of its price. Over seven years a share can grow many times over, and points would let its later trades decide. */
export function tally(results: ArrayLike<number>, cost = 0): Tally {
  let won = 0, lost = 0, wins = 0;
  const n = results.length;
  for (let i = 0; i < n; i++) { const p = results[i] - cost; if (p > 0) { won += p; wins++; } else lost -= p; }
  return {trades: n, win: n ? wins / n * 100 : 0, pf: lost ? won / lost : Infinity, avg: n ? (won - lost) / n : 0};
}
export const resultOf = (t: Trade, cost = 0) => t.points / t.entry * 100 - cost;
export const statsOf = (trades: Trade[], cost = 0) => tally(trades.map(t => resultOf(t)), cost);
export const showPf = (s: Tally) => (s.trades ? (s.pf === Infinity ? '∞' : f2(s.pf)) : '–');
export const showWin = (s: Tally) => (s.trades ? f1(s.win) + '%' : '–');
