export type Bar = [time: number, open: number, high: number, low: number, close: number, volume: number];
export type Zone = [age: number, date: string, bottom: number, top: number];
export interface Day {
  date: string; cpr_bottom: number | null; pivot: number | null; cpr_top: number | null; width_pct: number | null;
  base: string; narrower: number | null; wider: number | null; zones: Zone[]; start: number; end: number;
}
export interface Trade {
  dir: 1 | -1; side: 'Long' | 'Short'; date: string; signal_time: number; entry_time: number; entry: number; stop: number | null; target: number | null;
  exit_time: number; exit: number; reason: string; points: number; width_pct: number;
  /** The % of the shares that left at the target before the rest, when, and at which price. points counts both */
  part?: [percent: number, time: number, price: number];
  onClose?: boolean; zone?: [date: string, bottom: number, top: number] | null;
}
export interface RawStock {
  symbol: string; tick: number; jumps: [date: string, pct: number][]; bars: Bar[]; days: Day[]; index: Map<number, number>; barsOf(d: Day): Bar[];
}
export interface Result { signals: Map<number, string>; trades: Trade[]; status: Map<string, string> }
export interface Filters {
  side: 'both' | 'long' | 'short'; trend: {on: boolean; minutes: number; length: number}; rsi: {on: boolean; length: number; low: number; high: number};
}
export type Settings = Record<string, number | string>;
export function unpack(buffer: ArrayBuffer): RawStock;
export function runOn(stock: RawStock, name: string, settings: Settings, filters: Filters): Result;
export function rsiOf(bars: Bar[], length: number): Map<number, number>;
export function rsiFor(stock: RawStock, length: number): Map<number, number>;
export function trendFor(stock: RawStock, minutes: number, length: number): Map<number, {trend: number; close: number; sma: number | null}>;
export interface Account { final: number; drawdown: number; lowest: number; streak: number | null; paid: number | null; stopped: string | null }
export function equity(trades: Trade[], capital: number, leverage: number, cost: number): Account & {after: {date: string; shares: number; profit: number; balance: number}[]};
export function buyAndHold(bars: Bar[], days: Day[], index: Map<number, number>, capital: number): Account & {byDay: Map<string, number>};
