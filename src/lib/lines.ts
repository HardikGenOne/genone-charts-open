// Alerts on drawn lines: which lines a drawing has, how an alert keeps one, and following a drawing when it is moved or removed.
// The alerts engine never sees the drawings, because they stay in the browser. It gets a copy of the line, and a new one after each change.
import {useEffect} from 'react';
import {toast} from 'sonner';
import {lineAt, type Shape} from '../../server/alerts/lines';
import {placeOf} from '@/chart/draw';
import {addAlert, type Alert, changeAlert, openAlertBox, removeAlert, useAlerts} from './alerts';
import {now} from './site';
import {type Frame, regroup, type Stock} from './data';
import {type Drawing, drawingsOf, type Point, useDraw} from './drawings';

export type {Shape};
export const FibLevels = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618];
export interface Part { part: string; name: string; a: Point; b: Point }
/** The lines of a drawing that can have an alert. Each part's number is also its place in DrawLayer.lines */
export function partsOf(d: Drawing): Part[] {
  const [a, b, c] = d.points, level = (part: string, name: string, p: number): Part => ({part, name, a: [a[0], p], b: [(b ?? a)[0], p]});
  switch (d.tool) {
    case 'trend': case 'arrow': case 'ray': case 'extended': return a[0] === b[0] ? [] : [{part: '0', name: {trend: 'the trend line', arrow: 'the arrow', ray: 'the ray', extended: 'the extended line'}[d.tool], a, b}];
    case 'hline': case 'hray': return [level('0', 'the horizontal line', a[1])];
    case 'channel': { if (!c || a[0] === b[0]) return []; const off = c[1] - a[1], name = (up: boolean) => `the ${up ? 'upper' : 'lower'} channel line`; return [{part: '0', name: name(off <= 0), a, b}, {part: '1', name: name(off > 0), a: [a[0], a[1] + off], b: [b[0], b[1] + off]}]; }
    case 'rect': return [level('0', a[1] >= b[1] ? 'the top of the rectangle' : 'the bottom of the rectangle', a[1]), level('2', a[1] >= b[1] ? 'the bottom of the rectangle' : 'the top of the rectangle', b[1])];
    case 'fib': return FibLevels.map((l, i) => level(String(i + 1), `Fibonacci ${l}`, b[1] + (a[1] - b[1]) * l));
    case 'long': case 'short': return [level('4', `the entry of the ${d.tool} position`, a[1]), level('0', `the target of the ${d.tool} position`, b[1]), level('2', `the stop of the ${d.tool} position`, c[1])];
    default: return [];
  }
}
const sigOf = ({a, b}: Part) => (a[1] === b[1] ? `${+a[1].toFixed(4)}` : [...a, ...b].map(x => +x.toFixed(4)).join());
const whole = new WeakMap<Stock, Map<number, Stock['bars']>>();
/** The line as an alert keeps it: its price at the newest candle, and what each candle adds */
export function shapeOf(stock: Stock, d: Drawing, p: Part, frame: number): Shape {
  let known = whole.get(stock);
  if (!known) whole.set(stock, known = new Map());
  const bars = known.get(frame) ?? regroup(stock.bars, frame as Frame).bars; known.set(frame, bars);
  const last = bars.length - 1, i = placeOf(bars, frame, p.a[0]), k = placeOf(bars, frame, p.b[0]), slope = i === k ? 0 : (p.b[1] - p.a[1]) / (k - i);
  return {id: d.id, part: p.part, name: p.name, frame, at: bars[last][0], price: p.a[1] + slope * (last - i), slope, sig: sigOf(p)};
}
/** On a wide timeframe both ends of a short line can fall on one candle */
export const flatOn = (stock: Stock, p: Part, frame: number) => { const s = p.a[1] !== p.b[1] && shapeOf(stock, {id: ''} as Drawing, p, frame); return !!s && s.slope === 0; };
const at = (s: Shape, t: number) => { const days = useAlerts.getState().view?.days; return lineAt(s, t, days && {off: new Set(days.off), extra: new Set(days.extra)}); };
export const lineNow = (s: Shape) => at(s, now() / 1000 + 19_800);
export const levelNow = (s: Shape, bars: Stock['bars']) => at(s, bars[bars.length - 1][0]);
/** Opens the window for an alert on a drawing. An engine from before drawn lines can still watch the price of a level one */
export function alertOn(d: Drawing) {
  const level = d.tool === 'hline' || d.tool === 'hray';
  openAlertBox(level && !useAlerts.getState().view?.lines ? {kind: 'price', level: d.points[0][1]} : {kind: 'line', drawn: d.id});
}
/** The window for a new alert: on the chosen drawing, if there is one */
export function alertHere(symbol: string) {
  const {selected, hidden} = useDraw.getState(), d = hidden ? undefined : drawingsOf(symbol).find(x => x.id === selected);
  if (d && partsOf(d).length) alertOn(d); else openAlertBox();
}
/** The alerts of the drawings on this stock */
export const lineAlerts = (alerts: Alert[] | undefined, symbol: string) => (alerts ?? []).filter(a => a.symbol === symbol && a.shape);

/** Keeps the alerts of a stock's drawings in step with them, while its chart is open */
export function useLineAlerts(stock: Stock, close: number) {
  const {symbol} = stock.info, drawings = useDraw(s => drawingsOf(symbol, s)), alerts = useAlerts(s => s.view?.alerts);
  useEffect(() => {
    const timer = setTimeout(() => {
      for (const a of lineAlerts(alerts, symbol)) {
        const d = drawings.find(x => x.id === a.shape!.id), p = d && partsOf(d).find(x => x.part === a.shape!.part);
        if (!p || busy.has(a.id) || tried.get(a.id) === sigOf(p) || sigOf(p) === a.shape!.sig || flatOn(stock, p, a.shape!.frame)) continue;
        const shape = shapeOf(stock, d, p, a.shape!.frame), direction = a.minutes === null ? (shape.price > close ? 'above' as const : 'below' as const) : a.direction;
        busy.add(a.id); tried.set(a.id, shape.sig);
        changeAlert(a.id, {shape, direction}).then(() => { if (a.status === 'active') toast(`The alert on ${shape.name} moved with it`); }, (e: Error) => toast.error(`The alert on ${shape.name} still watches its old place. ${e.message}`)).finally(() => setTimeout(() => busy.delete(a.id), 3000));
      }
    }, 600);
    return () => clearTimeout(timer);
  }, [drawings, alerts, stock]);
}
/** A place that was sent is not sent again, also when it was refused */
const tried = new Map<number, string>(), busy = new Set<number>(), gone = new Map<string, Alert[]>();
// Only a drawing that disappears here takes its alerts with it. One that is not here at all was drawn in another browser
useDraw.subscribe((now, old) => {
  if (now.all === old.all) return;
  for (const symbol of new Set([...Object.keys(now.all), ...Object.keys(old.all)])) {
    if (now.all[symbol] === old.all[symbol]) continue;
    const here = new Set(drawingsOf(symbol, now).map(d => d.id)), before = new Set(drawingsOf(symbol, old).map(d => d.id)), alerts = lineAlerts(useAlerts.getState().view?.alerts, symbol);
    for (const id of before) if (!here.has(id)) {
      const own = alerts.filter(a => a.shape!.id === id && a.status !== 'done');
      if (!own.length) continue;
      gone.set(id, own);
      void Promise.all(own.map(a => removeAlert(a.id))).then(() => toast(`The alert on ${own[0].shape!.name} was removed with it. Undo brings both back`), (e: Error) => toast.error(e.message));
    }
    // Brought back with undo
    for (const id of here) if (!before.has(id) && gone.has(id)) { const own = gone.get(id)!; gone.delete(id); void Promise.all(own.filter(a => a.status === 'active').map(a => addAlert(a))).catch((e: Error) => toast.error(`The alert did not come back. ${e.message}`)); }
  }
});
