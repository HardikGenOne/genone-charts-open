// What an alert waits for, in words. The page and the phone messages use the same ones.
import type {Shape} from './lines';
export type Direction = 'above' | 'below';
export type Kind = 'price' | 'cpr' | 'rsi' | 'sma' | 'line';
export type Line = 'top' | 'pivot' | 'bottom';
export interface Condition {
  kind: Kind; direction: Direction;
  /** The price, or the value of the RSI. For a drawn line, its price when the alert went off. Not used by the others */
  level: number;
  /** The candles whose closes are looked at: 5, 15, 60 or 375 (a day). null: every trade, for prices only */
  minutes: number | null;
  /** Of the RSI or the SMA */
  length: number | null; line: Line | null;
  /** The line on the chart, for the kind "line" */
  shape: Shape | null;
}
export const Frames: Record<number, string> = {5: '5m', 15: '15m', 60: '1h', 375: '1D'};
export const Lines: Record<Line, string> = {top: 'CPR top', pivot: 'the pivot', bottom: 'CPR bottom'};
const price = (x: number) => '₹' + x.toLocaleString('en-IN', {minimumFractionDigits: 2, maximumFractionDigits: 2});

export function phrase(c: Condition, past = false): string {
  const up = c.direction === 'above', on = c.minutes ? ` on ${Frames[c.minutes]}` : '';
  if (c.kind === 'rsi') return `RSI ${c.length} ${past ? (up ? 'rose above' : 'fell below') : up ? 'rises above' : 'falls below'} ${c.level}${on}`;
  if (c.kind === 'price' && !c.minutes) return `${past ? (up ? 'rose to' : 'fell to') : up ? 'rises to' : 'falls to'} ${price(c.level)}`;
  if (c.kind === 'line') { const at = past && c.level > 0 ? ` at ${price(c.level)}` : ''; return c.minutes ? `${past ? 'closed' : 'closes'} ${c.direction} ${c.shape!.name}${at}${on}` : `${past ? (up ? 'rose to' : 'fell to') : up ? 'rises to' : 'falls to'} ${c.shape!.name}${at}`; }
  return `${past ? 'closed' : 'closes'} ${c.direction} ${c.kind === 'cpr' ? Lines[c.line!] : c.kind === 'sma' ? `SMA ${c.length}` : price(c.level)}${on}`;
}
/** {stock}, {price} and {time} in a message of your own */
export const fill = (text: string, stock: string, at: number, time: string) => text.replaceAll('{stock}', stock).replaceAll('{price}', price(at).slice(1)).replaceAll('{time}', time);
