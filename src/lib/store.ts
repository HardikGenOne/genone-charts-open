import {useMemo} from 'react';
import {create} from 'zustand';
import {persist} from 'zustand/middleware';
import type {Filters, Settings} from '@/engine/rules.js';
import type {Frame} from './data';
import type {By} from './sort';
import {kept, site} from './site';
import {baseOf, type ShownId, Strategies, type StrategyId, TrendFrames} from './strategies';

export const Layers = {cpr: 'CPR lines', breaks: 'Breakouts and breakdowns', trades: 'Trades', volume: 'Volume', rsi: 'RSI of the RSI filter', sma: 'SMA of the trend filter'};
export type Layer = keyof typeof Layers;
export type CostKind = 'cpr' | 'code';
interface State extends Filters {
  theme: 'dark' | 'light'; strategy: StrategyId; frame: Frame;
  /** The person's own strategy that is on the chart instead of `strategy`, as it was when they pressed Run */
  python: {name: string; source: string} | null;
  /** Only what differs from a strategy's starting settings */
  changes: Partial<Record<StrategyId, Settings>>;
  /** The person's own strategies have their own cost, so choosing one leaves the cost of the built-in ones alone */
  costs: Record<CostKind, {on: boolean; pct: number}>;
  show: Record<Layer, boolean>; account: {capital: number; leverage: number};
  last: string; recent: string[]; watch: string[]; removed: Partial<Record<string, string[]>>;
  panel: boolean; tab: 'strategy' | 'trades' | 'watch'; report: boolean; reportTab: 'equity' | 'years' | 'compare'; reportHeight: number; code: boolean; codeHeight: number; codeHelp: boolean;
  /** How the lists are sorted: the stocks and trades on the Backtest page, and the trades beside the chart */
  sorts: Record<'stocks' | 'own' | 'trades', {by: By[]; together: boolean}>;
  /** Fewest trades a stock needs to be listed, where the person chose it */
  least: Partial<Record<ShownId, number>>;
}
export const useStore = create<State>()(persist(() => ({
  theme: 'dark', strategy: 'retest', python: null, frame: 5, changes: {}, side: 'both',
  trend: {on: false, minutes: 120, length: 21}, rsi: {on: false, length: 14, low: 30, high: 70},
  costs: {cpr: {on: false, pct: 0.1}, code: {on: false, pct: 0.07}},
  show: {cpr: true, breaks: true, trades: true, volume: true, rsi: false, sma: false}, account: {capital: 50000, leverage: 5},
  last: site.guest ? 'QUBITRA' : 'M&M', recent: [], watch: [], removed: {},
  panel: true, tab: 'strategy', report: false, reportTab: 'equity', reportHeight: 400, code: false, codeHeight: 420, codeHelp: true,
  sorts: {stocks: {by: [{name: 'PF after', down: true}], together: true}, own: {by: [{name: 'Date', down: true}], together: false}, trades: {by: [{name: 'Date', down: false}], together: false}}, least: {},
} as State), {name: kept('pivot') /* the site's first name; changing it would lose saved settings and watchlists */, version: 1,
  // What was saved before one of these existed gets its starting value
  merge: (saved, start) => { const s = (saved ?? {}) as Partial<State>; return {...start, ...s, costs: {...start.costs, ...s.costs}, sorts: {...start.sorts, ...s.sorts}}; }}));
export const set = useStore.setState;

/** What is on the chart now */
export const shownId = (s: State): ShownId => (s.python ? 'code' : s.strategy);
export const useShownId = () => useStore(shownId);
export const useShownName = () => useStore(s => s.python?.name ?? Strategies[s.strategy].name);
/** Chooses one of the site's own strategies */
export const choose = (strategy: StrategyId) => set({strategy, python: null});
export const costKind = (id: ShownId): CostKind => (id === 'code' ? id : 'cpr');
export const settingsOf = (s: State, id: StrategyId): Settings => ({...baseOf(id), ...s.changes[id]});
export const useSettings = (id: StrategyId) => { const c = useStore(s => s.changes[id]); return useMemo(() => ({...baseOf(id), ...c}), [id, c]); };
export const useFilters = (): Filters => { const side = useStore(s => s.side), trend = useStore(s => s.trend), rsi = useStore(s => s.rsi); return useMemo(() => ({side, trend, rsi}), [side, trend, rsi]); };
/** The cost taken off each trade right now, in % */
export const useCost = () => useStore(s => { const c = s.costs[costKind(shownId(s))]; return c.on ? c.pct : 0; });
export function changeSetting(id: StrategyId, key: string, value: number | string) {
  set(s => { const next = {...s.changes[id], [key]: value}; if (baseOf(id)[key] === value) delete next[key]; return {changes: {...s.changes, [id]: next}}; });
}
export const filtersOn = (f: Filters) => [f.side !== 'both' && `${f.side}s only`, f.trend.on && `${TrendFrames[f.trend.minutes]} SMA ${f.trend.length}`, f.rsi.on && `RSI ${f.rsi.length}`].filter(Boolean).join(', ') || 'none';
export const toggleWatch = (symbol: string) => set(s => ({watch: s.watch.includes(symbol) ? s.watch.filter(x => x !== symbol) : [...s.watch, symbol]}));
