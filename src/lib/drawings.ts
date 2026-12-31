// The drawings on the charts: what they are, and where they are kept. They stay in this browser, one list for each stock.
import {toast} from 'sonner';
import {kept} from './site';
import {create} from 'zustand';
import {createJSONStorage, persist} from 'zustand/middleware';

export const Tools = {
  trend: 'Trend line', arrow: 'Arrow', ray: 'Ray', extended: 'Extended line', hline: 'Horizontal line', hray: 'Horizontal ray', vline: 'Vertical line', channel: 'Parallel channel',
  fib: 'Fibonacci retracement', rect: 'Rectangle', brush: 'Brush', long: 'Long position', short: 'Short position', text: 'Text', measure: 'Measure',
};
export type Tool = keyof typeof Tools;
/** How many places are clicked. The brush is drawn in one go */
export const Clicks: Record<Tool, number> = {trend: 2, arrow: 2, ray: 2, extended: 2, hline: 1, hray: 1, vline: 1, channel: 3, fib: 2, rect: 2, brush: 0, long: 1, short: 1, text: 1, measure: 2};
/** With Alt, as in TradingView */
export const Keys: Partial<Record<Tool, string>> = {trend: 'T', hline: 'H', hray: 'J', vline: 'V', fib: 'F', rect: 'Shift + R'};

/** Colours of the theme by name, so a drawing stays readable when the theme changes */
export const Inks = ['accent', 'tc', 'bc', 'up', 'down', 'signal', 'text', 'dim'] as const;
export const InkNames: Record<Ink, string> = {accent: 'Main colour', tc: 'Blue', bc: 'Pink', up: 'Green', down: 'Red', signal: 'Yellow', text: 'Text colour', dim: 'Grey'};
export type Ink = (typeof Inks)[number];
export interface Look { ink: Ink; width: number; dash: 0 | 1 | 2 }
/** A place on the chart by its time, so it is the same place in every timeframe */
export type Point = [time: number, price: number];
/** Points of a channel: both ends of its line, then the start of the other line. Of a position: start and entry, end and target, end and stop */
export interface Drawing extends Look { id: string; tool: Tool; points: Point[]; text?: string; locked?: boolean }

interface State {
  all: Record<string, Drawing[]>; looks: Partial<Record<Tool, Look>>; recent: Tool[]; magnet: boolean; stay: boolean;
  tool: Tool | null; /** Places clicked so far */ step: number; selected: string | null; locked: boolean; hidden: boolean;
  past: Record<string, Drawing[][]>; future: Record<string, Drawing[][]>;
}
let warned = false;
export const useDraw = create<State>()(persist(() => ({
  all: {}, looks: {}, recent: [], magnet: false, stay: false, tool: null, step: 0, selected: null, locked: false, hidden: false, past: {}, future: {},
} as State), {
  name: kept('genone-drawings'), version: 1, partialize: ({all, looks, recent, magnet, stay}) => ({all, looks, recent, magnet, stay}) as State,
  storage: createJSONStorage(() => ({
    getItem: k => localStorage.getItem(k), removeItem: k => localStorage.removeItem(k),
    setItem: (k, v) => { try { localStorage.setItem(k, v); warned = false; } catch { if (!warned) toast.error('The browser has no room left, so new drawings are not saved'); warned = true; } },
  })),
}));
// Another tab changed the drawings: take them over, or this tab would later write its older ones back
window.addEventListener('storage', e => { if (e.key === kept('genone-drawings')) { useDraw.persist.rehydrate(); useDraw.setState({past: {}, future: {}}); } });

const None: Drawing[] = [];
export const drawingsOf = (symbol: string, s = useDraw.getState()) => s.all[symbol] ?? None;
export const lookOf = (tool: Tool): Look => useDraw.getState().looks[tool] ?? {ink: tool === 'text' ? 'text' : tool === 'fib' ? 'signal' : tool === 'rect' || tool === 'channel' ? 'tc' : 'accent', width: 2, dash: 0};
export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

/** Replaces a stock's drawings. Every change can be undone, unless it only continues the one before */
export function change(symbol: string, to: (now: Drawing[]) => Drawing[], more: Partial<State> = {}, step = true) {
  useDraw.setState(s => {
    const now = drawingsOf(symbol, s), next = to(now), all = {...s.all, [symbol]: next};
    if (!next.length) delete all[symbol];
    return {all, ...(step && {past: {...s.past, [symbol]: [...s.past[symbol] ?? [], now].slice(-100)}, future: {...s.future, [symbol]: []}}), ...more};
  });
}
function travel(symbol: string, from: 'past' | 'future', to: 'past' | 'future') {
  useDraw.setState(s => {
    const steps = s[from][symbol] ?? [], next = steps[steps.length - 1];
    if (!next) return s;
    const all = {...s.all, [symbol]: next};
    if (!next.length) delete all[symbol];
    return {all, [from]: {...s[from], [symbol]: steps.slice(0, -1)}, [to]: {...s[to], [symbol]: [...s[to][symbol] ?? [], drawingsOf(symbol, s)]}, selected: next.some(d => d.id === s.selected) ? s.selected : null};
  });
}
export const undo = (symbol: string) => travel(symbol, 'past', 'future');
export const redo = (symbol: string) => travel(symbol, 'future', 'past');
export const edit = (symbol: string, id: string, to: Partial<Drawing>, step = true) => change(symbol, l => l.map(d => (d.id === id ? {...d, ...to} : d)), {}, step);
export const remove = (symbol: string, id: string) => change(symbol, l => l.filter(d => d.id !== id), {selected: null});
/** Chooses a tool. Drawing with everything hidden would look broken, so it shows them again */
export const take = (tool: Tool | null) => useDraw.setState(s => ({tool, step: 0, selected: null, ...(tool && {hidden: false, recent: [tool, ...s.recent.filter(t => t !== tool)]})}));
