import type {Settings} from '@/engine/rules.js';
import {theList} from './data';

export interface Field { label: string; min?: number; max?: number; step?: number; time?: boolean; whole?: boolean }
const Fields: Record<string, Field> = {
  minWidth: {label: 'CPR width from (%)', min: 0, max: 5, step: 0.05}, maxWidth: {label: 'CPR width to (%)', min: 0, max: 5, step: 0.05},
  hold: {label: 'Opening candles to hold', min: 1, max: 12, step: 1, whole: true}, lookback: {label: 'Look back (sessions)', min: 1, max: 20, step: 1, whole: true},
  buffer: {label: 'Stop beyond CPR (%)', min: 0, max: 2, step: 0.05},
  minStop: {label: 'Smallest stop (%)', min: 0, max: 3, step: 0.05}, target: {label: 'Target (× CPR width)', min: 0.1, max: 10, step: 0.05},
  maxTrades: {label: 'Most trades per day', min: 1, max: 20, step: 1, whole: true}, lastEntry: {label: 'No entry after', time: true},
};
const Short: Record<string, string> = {minWidth: 'width from', maxWidth: 'width to', hold: 'opening candles', lookback: 'look back', buffer: 'stop space', minStop: 'smallest stop', target: 'target',
  maxTrades: 'trades a day', lastEntry: 'no entry after', share: 'share of days'};

export type StrategyId = 'retest' | 'pullback' | 'breakout' | 'fade' | 'virgin';
interface Strategy { name: string; keys: string[]; fields?: Record<string, Field>; rules: string }
export const Strategies: Record<StrategyId, Strategy> = {
  retest: {name: 'Break and retest', keys: ['minWidth', 'maxWidth', 'buffer', 'target', 'maxTrades', 'lastEntry'],
    rules: 'A candle closes outside the CPR. A limit order waits at the line it broke. The stop is beyond the opposite line and the target is a multiple of the CPR width.'},
  pullback: {name: 'Trend pullback', keys: ['hold', 'target', 'maxTrades', 'lastEntry'], fields: {target: {label: 'Target (%, 0 = none)', min: 0, max: 10, step: 0.1}},
    rules: 'The day opens above the CPR and the first candles all close above it. Then a candle dips to the top line and closes back above it: buy at the next open. Exit after a candle closes below the top line. Shorts are the mirror image at the bottom line.'},
  breakout: {name: 'Narrow CPR breakout', keys: ['share', 'buffer', 'minStop', 'target', 'maxTrades', 'lastEntry'],
    fields: {share: {label: 'Narrowest days (%)', min: 5, max: 100, step: 5}, target: {label: 'Target (%, 0 = none)', min: 0, max: 10, step: 0.1}},
    rules: 'Only on days when the CPR is among the narrowest of the last 20 days. A candle closes outside the CPR: enter that way at the next open. The stop is beyond the opposite line, but never closer than the smallest stop distance.'},
  fade: {name: 'Wide CPR fade', keys: ['share', 'buffer', 'maxTrades', 'lastEntry'],
    fields: {share: {label: 'Widest days (%)', min: 5, max: 100, step: 5}, buffer: {label: 'Stop beyond candle (%)', min: 0, max: 2, step: 0.05}},
    rules: 'Only on days when the CPR is among the widest of the last 20 days. Price inside the CPR touches an edge and closes back inside: trade towards the pivot, which is the target. The stop is just beyond the signal candle.'},
  virgin: {name: 'Virgin CPR', keys: ['lookback', 'buffer', 'minStop', 'target', 'maxTrades', 'lastEntry'], fields: {target: {label: 'Target (× risk, 0 = none)', min: 0, max: 10, step: 0.1}},
    rules: 'A recent CPR that price has never touched (yellow zone). The first candle to touch it closes back out on the side it came from: trade that way at the next open. If the first touch is not rejected, that level is used up.'},
};
/** What the chart and the results show: one of these strategies, or "code", the person's own in Python */
export type ShownId = StrategyId | 'code';
export const StrategyIds = Object.keys(Strategies) as StrategyId[];
export const fieldOf = (id: StrategyId, key: string) => Strategies[id].fields?.[key] ?? Fields[key];
export const usesBreaks = (id: ShownId) => id === 'retest' || id === 'breakout';
/** The settings a strategy starts with */
export const baseOf = (id: StrategyId): Settings => id === 'retest' ? theList().settings
  : {...theList().defaults[id], squareOff: theList().settings.squareOff};
export const describe = (id: StrategyId, s: Settings) => Strategies[id].keys.map(k => `${Short[k]} ${s[k]}`).join(', ');
export const TrendFrames: Record<number, string> = {15: '15-minute', 30: '30-minute', 60: '1-hour', 120: '2-hour', 240: '4-hour', 375: '1-day'};
