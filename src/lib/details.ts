import type {Trade} from '@/engine/rules.js';
/** Every way the engines close a trade */
export const Reasons = ['Stop', 'Target', 'Square-off', 'Exit by the code'];
/** One stock's trades in columns, which crosses to the page and is kept far more cheaply than a list of objects. NaN: none */
export interface Details { entryTime: Int32Array; exitTime: Int32Array; entry: Float64Array; exit: Float64Array; stop: Float64Array; target: Float64Array; reason: Uint8Array;
  /** % that left at the target before the rest, with when and at which price */ part: Float32Array; partTime: Int32Array; partPrice: Float64Array }
export const detailsOf = (T: Trade[]): Details => ({
  entryTime: Int32Array.from(T, x => x.entry_time), exitTime: Int32Array.from(T, x => x.exit_time), entry: Float64Array.from(T, x => x.entry), exit: Float64Array.from(T, x => x.exit), stop: Float64Array.from(T, x => x.stop ?? NaN), target: Float64Array.from(T, x => x.target ?? NaN),
  reason: Uint8Array.from(T, x => Reasons.indexOf(x.reason)), part: Float32Array.from(T, x => x.part?.[0] ?? 0), partTime: Int32Array.from(T, x => x.part?.[1] ?? 0), partPrice: Float64Array.from(T, x => x.part?.[2] ?? NaN)});
export const exitWords = (d: Details, k: number) => (d.part[k] ? `${Math.round(d.part[k])}% target, ` : '') + Reasons[d.reason[k]].toLowerCase();
