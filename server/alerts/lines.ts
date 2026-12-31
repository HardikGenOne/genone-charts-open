// A line someone drew on a chart, in the form an alert keeps it: a price at one candle, and how much it changes with each candle.
// Counted in candles, not in hours, because that is what makes it straight on the chart: nights, weekends and holidays take no room there.
export interface Shape {
  /** The drawing it belongs to, in the browser that has it, and which of its lines */
  id: string; part: string;
  /** For messages: "the trend line" */
  name: string;
  /** The candles it is counted in: 5, 15, 60 or 375 minutes */
  frame: number;
  /** A candle's time (Indian clock time in seconds, as on the chart), the price of the line there, and what each candle adds */
  at: number; price: number; slope: number;
  /** The places it was made from, to notice when the drawing is moved */
  sig: string;
}
/** Days that differ from the weekdays, as numbers of days since 1970: off are holidays, extra are sessions at a weekend */
export interface Calendar { off: Set<number>; extra: Set<number> }
export const Plain: Calendar = {off: new Set(), extra: new Set()};
export const dayOf = (t: number) => Math.floor(t / 86400), isWeekday = (day: number) => (day + 4) % 7 % 6 !== 0;

const slotOf = (t: number, frame: number) => Math.max(0, Math.min(Math.ceil(375 / frame) - 1, Math.floor((Math.floor(t % 86400 / 60) - 555) / frame)));
/** The price of the line at a time. After its last point it goes on in the same direction */
export function lineAt(s: Shape, t: number, c: Calendar = Plain): number {
  let days = 0;
  const from = dayOf(s.at), to = dayOf(t), [a, b] = from < to ? [from, to] : [to, from];
  for (let d = a + 1; d <= b; d++) if ((isWeekday(d) && !c.off.has(d)) || c.extra.has(d)) days++;
  return s.price + s.slope * ((from < to ? days : -days) * Math.ceil(375 / s.frame) + slotOf(t, s.frame) - slotOf(s.at, s.frame));
}
/** What a page sent, or null if it is not a line */
export function readShape(x: any): Shape | null {
  const text = (v: unknown, most: number): v is string => typeof v === 'string' && v.length > 0 && v.length <= most, number = (v: unknown, most: number): v is number => typeof v === 'number' && Math.abs(v) < most;
  if (!x || !text(x.id, 40) || !text(x.part, 4) || !text(x.name, 60) || /[\n\r]/.test(x.name) || !text(x.sig, 200) || ![5, 15, 60, 375].includes(x.frame) || !number(x.price, 1e7) || !number(x.slope, 1e6) || !number(x.at, 1e10) || x.at < 9e8) return null;
  const {id, part, name, frame, at, price, slope, sig} = x;
  return {id, part, name, frame, at, price, slope, sig};
}
