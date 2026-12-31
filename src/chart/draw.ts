// Drawing on the price chart: puts the drawings on it, and lets the pointer make, choose and move them.
// While something is moved it lives only here. It is saved once, when it is let go.
import type {IPrimitivePaneRenderer, ISeriesPrimitive, ISeriesPrimitiveAxisView, Time} from 'lightweight-charts';
import type {Bar} from '@/engine/rules.js';
import {change, Clicks, type Drawing, drawingsOf, edit, lookOf, newId, type Point, redo, remove, take, type Tool, undo, useDraw} from '@/lib/drawings';
import {FibLevels as Levels} from '@/lib/lines';
import {clock, dateOf, dayName, f2, pct, plural, price, signed} from '@/lib/format';

type Ctx = CanvasRenderingContext2D;
type XY = [x: number, y: number];
/** What this needs to know about the chart it is on */
export interface Host {
  bars: () => Bar[]; frame: () => number; symbol: () => string; tick: () => number;
  x: (bar: number) => number; y: (price: number) => number; priceAt: (y: number) => number; gap: () => number; size: () => {width: number; height: number};
  colour: (name: string) => string; font: () => string;
}
const Straight: Tool[] = ['trend', 'arrow', 'ray', 'extended', 'channel'];
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

// ───── Times and places. After the last candle, places are the candles still to come, on weekdays ─────
const Day = 86400, Open = 555, weekday = (day: number) => (day + 4) % 7 % 6 !== 0;
const perDay = (frame: number) => Math.ceil(375 / frame), slotOf = (t: number, frame: number) => clamp(Math.floor((Math.floor(t % Day / 60) - Open) / frame), 0, perDay(frame) - 1);
export function timeAt(bars: Bar[], frame: number, i: number): number {
  const last = bars.length - 1;
  if (i <= last) return bars[Math.max(0, i)][0];
  const n = perDay(frame), slot = slotOf(bars[last][0], frame) + i - last;
  let day = Math.floor(bars[last][0] / Day);
  for (let left = Math.floor(slot / n); left > 0;) if (weekday(++day)) left--;
  return day * Day + (Open + slot % n * frame) * 60;
}
export function placeOf(bars: Bar[], frame: number, t: number): number {
  const last = bars.length - 1, end = bars[last][0], from = Math.floor(end / Day), to = Math.floor(t / Day);
  if (t > end && (to > from || slotOf(t, frame) > slotOf(end, frame))) {
    let days = 0;
    for (let d = from; d < to;) if (weekday(++d)) days++;
    return last + days * perDay(frame) + slotOf(t, frame) - slotOf(end, frame);
  }
  let a = 0, b = last;
  while (a < b) { const m = (a + b + 1) >> 1; if (bars[m][0] <= t) a = m; else b = m - 1; }
  return a;
}
const toLine = (x: number, y: number, [x1, y1]: XY, [x2, y2]: XY) => {
  const dx = x2 - x1, dy = y2 - y1, k = dx || dy ? clamp(((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy), 0, 1) : 0;
  return Math.hypot(x - x1 - k * dx, y - y1 - k * dy);
};
/** Leaves out the points of a brush stroke that change its shape by less than a pixel */
function thin(p: XY[]): number[] {
  const keep = new Set([0, p.length - 1]), rest: [number, number][] = [[0, p.length - 1]];
  while (rest.length) {
    const [a, b] = rest.pop()!;
    let far = 0.8, at = -1;
    for (let i = a + 1; i < b; i++) { const d = toLine(...p[i], p[a], p[b]); if (d > far) { far = d; at = i; } }
    if (at > 0) { keep.add(at); rest.push([a, at], [at, b]); }
  }
  return [...keep].sort((a, b) => a - b);
}

export class DrawLayer implements ISeriesPrimitive<Time> {
  /** Told when something is being drawn or moved, or no longer */
  onBusy: () => void = () => {};
  /** The drawing the right-click menu was opened on */
  under: Drawing | null = null;
  /** The lines with an active alert, as "drawing part" */
  private alerted = new Set<string>();
  alerts(lines: string[]) { this.alerted = new Set(lines); this.redraw(); }
  private redraw = () => {};
  private draft: Drawing | null = null; private ruler: Drawing | null = null;
  private drag: {from: XY; handle: number; was: Drawing; now: Drawing; moved: boolean} | null = null;
  private press: XY | null = null; private mine = false; private hover: string | null = null; private copied: Drawing | null = null;
  private boxes = new Map<string, [x: number, y: number, w: number, h: number]>();       // where each text was drawn
  private stop = new AbortController();

  constructor(private el: HTMLElement, private h: Host) {
    const on = {capture: true, signal: this.stop.signal}, block = (e: Event) => { if (this.mine) { e.stopPropagation(); if (e.type === 'touchstart') e.preventDefault(); } };
    // The library listens for mouse and touch events, so it never sees a press that belongs to a drawing, but its crosshair keeps following
    el.addEventListener('pointerdown', this.down, on); el.addEventListener('mousedown', block, on); el.addEventListener('touchstart', block, {...on, passive: false});
    el.addEventListener('contextmenu', this.menu, on);
    el.addEventListener('pointerleave', () => { if (this.hover && !this.drag) { this.hover = null; this.redraw(); } }, on);
    addEventListener('pointermove', this.move, on); addEventListener('pointerup', this.up, on); addEventListener('pointercancel', () => this.cancel(), on);
    addEventListener('keydown', this.key, {signal: this.stop.signal});
    const off = useDraw.subscribe((s, old) => { if (s.tool !== old.tool) { this.draft = null; this.ruler = null; this.onBusy(); } this.redraw(); });
    this.stop.signal.addEventListener('abort', off);
  }
  destroy() { this.stop.abort(); useDraw.setState({tool: null, selected: null, step: 0}); }
  /** Another stock or timeframe: whatever was half done is dropped */
  reset(stock: boolean) { this.draft = this.ruler = this.drag = null; this.hover = null; this.boxes.clear(); useDraw.setState(s => ({step: 0, selected: stock ? null : s.selected})); }
  get busy() { return !!(this.drag || this.draft || useDraw.getState().tool); }

  // ───── Between the chart and the pointer ─────
  private place = (t: number) => placeOf(this.h.bars(), this.h.frame(), t);
  private time = (i: number) => timeAt(this.h.bars(), this.h.frame(), i);
  /** The library only knows whole candles. A brush also goes between them */
  private px = (i: number) => this.h.x(0) + i * this.h.gap();
  private xy = ([t, p]: Point, brush = false): XY => {
    let i = this.place(t);
    if (brush) i += clamp((t - this.time(i)) / (this.h.frame() * 60), 0, 1) - 0.5;
    return [this.px(i), this.h.y(p)];
  };
  private round = (p: number) => { const t = this.h.tick(); return +(Math.round(p / t) * t).toFixed(2); };
  private local(e: PointerEvent | MouseEvent): XY { const b = this.el.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; }
  private inside([x, y]: XY) { const {width, height} = this.h.size(); return x >= 0 && y >= 0 && x < width && y < height && this.h.bars().length > 0; }
  private free([x, y]: XY): Point { const i = (x - this.h.x(0)) / this.h.gap(), n = Math.max(0, Math.round(i)); return [Math.round(this.time(n) + clamp(i - n + 0.5, 0, 0.999) * this.h.frame() * 60), +this.h.priceAt(y).toFixed(2)]; }
  /** The candle and price under the pointer. The magnet takes the nearest open, high, low or close, and Shift keeps lines level, upright or at 45° */
  private snap([x, y]: XY, e: PointerEvent, anchor?: Point): Point {
    const bars = this.h.bars();
    let i = Math.max(0, Math.round((x - this.h.x(0)) / this.h.gap())), p = this.h.priceAt(y);
    if (anchor && e.shiftKey) {
      const [ax, ay] = this.xy(anchor), turn = Math.round(Math.atan2(y - ay, x - ax) / (Math.PI / 4));
      if (turn % 4 === 0) return [this.time(i), anchor[1]];
      if (turn % 2 === 0) i = this.place(anchor[0]); else p = this.h.priceAt(ay + Math.sign(y - ay) * Math.abs(this.px(i) - ax));
      return [this.time(i), this.round(p)];
    }
    if (useDraw.getState().magnet !== (e.metaKey || e.ctrlKey) && bars[i]) {
      const near = bars[i].slice(1, 5).map(v => [Math.abs(this.h.y(v) - y), v]).sort((a, b) => a[0] - b[0])[0];
      if (near[0] < 28) return [this.time(i), near[1]];
    }
    return [this.time(i), this.round(p)];
  }
  /** What is shown now: the saved drawings, with the one being moved where the pointer has it */
  private list() { return useDraw.getState().hidden ? [] : drawingsOf(this.h.symbol()).map(d => (this.drag?.was.id === d.id ? this.drag.now : d)); }

  // ───── Shapes ─────
  /** Every straight line a drawing consists of */
  private lines(d: Drawing): [XY, XY][] {
    const {width: w, height: h} = this.h.size(), p = d.points.map(q => this.xy(q, d.tool === 'brush')), [a, b] = p, x1 = Math.min(a[0], b?.[0] ?? 0), x2 = Math.max(a[0], b?.[0] ?? 0);
    const on = ([x, y]: XY, [u, v]: XY): XY => { const k = (w + h) * 2 / (Math.hypot(u - x, v - y) || 1) + Math.hypot(x - w / 2, y - h / 2) / (Math.hypot(u - x, v - y) || 1); return [x + (u - x) * k, y + (v - y) * k]; };
    const box = (l: number, t: number, r: number, m: number): [XY, XY][] => [[[l, t], [r, t]], [[r, t], [r, m]], [[r, m], [l, m]], [[l, m], [l, t]]];
    switch (d.tool) {
      case 'hline': return [[[0, a[1]], [w, a[1]]]];
      case 'hray': return [[a, [Math.max(a[0], w), a[1]]]];
      case 'vline': return [[[a[0], 0], [a[0], h]]];
      case 'ray': return [[a, on(a, b)]];
      case 'extended': return [[on(b, a), on(a, b)]];
      case 'channel': { if (!p[2]) return [[a, b]]; const off = p[2][1] - a[1]; return [[a, b], [[a[0], a[1] + off], [b[0], b[1] + off]]]; }
      case 'rect': return box(x1, a[1], x2, b[1]);
      case 'fib': return [[a, b], ...Levels.map((l): [XY, XY] => { const y = b[1] + (a[1] - b[1]) * l; return [[x1, y], [x2, y]]; })];
      case 'long': case 'short': { const r = Math.max(b[0], a[0] + 6); return [...box(a[0], b[1], r, p[2][1]), [a, [r, a[1]]]]; }
      case 'text': return [];
      default: return p.slice(1).map((q, i) => [p[i], q]);
    }
  }
  private handles(d: Drawing): XY[] {
    const {width: w, height: h} = this.h.size(), p = d.points.map(q => this.xy(q)), [a, b, c] = p;
    switch (d.tool) {
      case 'hline': return [[w / 2, a[1]]];
      case 'vline': return [[a[0], h / 2]];
      case 'channel': return c ? [a, b, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + c[1] - a[1]]] : [a, b];
      case 'rect': return [a, b, [a[0], b[1]], [b[0], a[1]]];
      case 'long': case 'short': { const r = Math.max(b[0], a[0] + 6); return [a, [a[0], b[1]], [a[0], c[1]], [r, a[1]]]; }
      case 'text': case 'brush': case 'measure': return [];
      default: return p;
    }
  }
  /** The drawing under the pointer, and which of its handles. Those on top come first */
  private find([x, y]: XY, near: number): {d: Drawing; handle: number} | null {
    const all = this.list().reverse(), {selected} = useDraw.getState(), first = all.find(d => d.id === selected);
    for (const d of first ? [first, ...all] : all) {
      // Handles count only where they are seen, so a long line can still be taken anywhere
      const handle = d.id === selected || d.id === this.hover ? this.handles(d).findIndex(([u, v]) => Math.hypot(u - x, v - y) < near + 4) : -1;
      if (handle >= 0) return {d, handle};
      const t = this.boxes.get(d.id);
      if (d.tool === 'text' ? t && x > t[0] - 6 && x < t[0] + t[2] + 6 && y > t[1] - 6 && y < t[1] + t[3] + 6 : this.lines(d).some(([p, q]) => toLine(x, y, p, q) < near)) return {d, handle: -1};
    }
    return null;
  }
  /** A click inside a shape chooses it, but a drag there still moves the chart */
  private around([x, y]: XY) {
    return this.list().reverse().find(d => {
      if (!['rect', 'fib', 'long', 'short', 'channel'].includes(d.tool)) return false;
      const l = this.lines(d);
      if (d.tool === 'channel') { const [[a, b], [c]] = l, k = (x - a[0]) / (b[0] - a[0] || 1), top = a[1] + (b[1] - a[1]) * k, off = c[1] - a[1]; return k >= 0 && k <= 1 && y >= Math.min(top, top + off) && y <= Math.max(top, top + off); }
      const xs = l.flatMap(([p, q]) => [p[0], q[0]]), ys = l.flatMap(([p, q]) => [p[1], q[1]]);
      return x >= Math.min(...xs) && x <= Math.max(...xs) && y >= Math.min(...ys) && y <= Math.max(...ys);
    });
  }

  // ───── Making and moving ─────
  private moved(at: XY, e: PointerEvent): Drawing {
    const {was, from, handle} = this.drag!, h = was.tool === 'hline' || was.tool === 'vline' ? 0 : handle, p = was.points.map(q => [...q] as Point);
    if (h < 0) {
      const brush = was.tool === 'brush', places = p.map(q => this.place(q[0])), by = Math.max(-Math.min(...places), Math.round((at[0] - from[0]) / this.h.gap())), up = this.h.priceAt(at[1]) - this.h.priceAt(from[1]);
      p.forEach((q, i) => { if (by) q[0] = this.time(places[i] + by) + (brush ? q[0] - this.time(places[i]) : 0); q[1] = brush ? +(q[1] + up).toFixed(2) : this.round(q[1] + up); });
      return {...was, points: p};
    }
    const to = this.snap(at, e, Straight.includes(was.tool) && h < 2 ? p[1 - h] : undefined);
    if (was.tool === 'long' || was.tool === 'short') {
      const side = was.tool === 'long' ? 1 : -1, tick = this.h.tick() * side, between = (v: number, a: number, b: number) => clamp(v, Math.min(a, b), Math.max(a, b)), i = this.place(to[0]);
      if (h === 0) p[0] = [this.time(Math.min(i, this.place(p[1][0]) - 1)), between(to[1], p[2][1] + tick, p[1][1] - tick)];
      if (h === 1) p[1][1] = side * Math.max(side * to[1], side * (p[0][1] + tick));
      if (h === 2) p[2][1] = Math.max(this.h.tick(), side * Math.min(side * to[1], side * (p[0][1] - tick)));
      if (h === 3) p[1][0] = p[2][0] = this.time(Math.max(i, this.place(p[0][0]) + 1));
    } else if (was.tool === 'channel') {
      const off = p[2][1] - p[0][1];
      if (h < 2) { p[h] = to; p[2] = [p[0][0], this.round(p[0][1] + off)]; } else p[2] = this.beside(p, at);
    } else if (was.tool === 'rect' && h > 1) { p[h === 2 ? 0 : 1][0] = to[0]; p[h === 2 ? 1 : 0][1] = to[1]; }
    else p[h] = to;
    return {...was, points: p};
  }
  /** The start of a channel's second line, which passes through the pointer */
  private beside(p: Point[], [x, y]: XY): Point {
    const [a, b] = [this.xy(p[0]), this.xy(p[1])], line = a[1] + (b[1] - a[1]) * (b[0] === a[0] ? 0 : (x - a[0]) / (b[0] - a[0]));
    return [p[0][0], this.round(this.h.priceAt(a[1] + y - line))];
  }
  private follow(at: XY, e: PointerEvent) {
    const d = this.draft!, n = d.points.length - 1;
    if (d.tool === 'channel' && n === 2) d.points[2] = this.beside(d.points, at);
    else d.points[n] = this.snap(at, e, n === 1 && (Straight.includes(d.tool)) ? d.points[0] : undefined);
  }
  private finish(d: Drawing) {
    this.draft = null;
    const {stay, tool} = useDraw.getState();
    if (d.tool === 'measure') { take(null); this.ruler = d; }
    else change(this.h.symbol(), l => [...l, d], {selected: stay && d.tool !== 'text' ? null : d.id, step: 0, tool: stay && d.tool !== 'text' ? tool : null});
    this.onBusy(); this.redraw();
  }
  private down = (e: PointerEvent) => {
    if (!e.isPrimary) { this.mine = false; return this.cancel(); }           // a second finger zooms the chart
    const at = this.local(e), {tool, locked} = useDraw.getState();
    this.mine = false; this.press = null;
    if (e.button || !this.inside(at) || (e.pointerType === 'mouse' && e.ctrlKey && /Mac/.test(navigator.platform))) return;
    this.press = at;
    if (this.ruler) { this.ruler = null; this.redraw(); }
    const found = tool || this.draft ? null : this.find(at, e.pointerType === 'mouse' ? 6 : 14), use = this.draft?.tool ?? tool ?? (e.shiftKey && !found ? 'measure' : null);
    if (use) {
      this.mine = true;
      if (this.draft && use !== 'brush') this.follow(at, e);
      else {
        this.second = false;
        this.draft = {id: newId(), tool: use, ...lookOf(use), points: use === 'brush' ? [this.free(at)] : Clicks[use] > 1 ? [this.snap(at, e), this.snap(at, e)] : [this.snap(at, e)]};
        if (use !== 'brush' && Clicks[use] > 1) useDraw.setState({step: 1});
      }
      this.onBusy(); this.redraw();
    } else if (found) {
      this.mine = true;
      useDraw.setState({selected: found.d.id});
      if (!locked && !found.d.locked) { this.drag = {from: at, handle: found.handle, was: found.d, now: found.d, moved: false}; this.onBusy(); }
    }
  };
  private move = (e: PointerEvent) => {
    if (!e.isPrimary || !(this.draft || this.drag)) return;
    const at = this.local(e);
    if (this.drag) {
      if (!this.drag.moved && Math.hypot(at[0] - this.drag.from[0], at[1] - this.drag.from[1]) < (e.pointerType === 'mouse' ? 3 : 8)) return;
      this.drag.moved = true; this.drag.now = this.moved(at, e);
    } else if (this.draft!.tool === 'brush') { for (const x of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) this.draft!.points.push(this.free(this.local(x))); }
    else this.follow(at, e);
    this.redraw();
  };
  private up = (e: PointerEvent) => {
    if (!e.isPrimary) return;
    const {press, drag, draft} = this, at = this.local(e), still = !!press && Math.hypot(at[0] - press[0], at[1] - press[1]) < 6;
    this.press = null;
    if (drag) {
      this.drag = null;
      if (drag.moved) edit(this.h.symbol(), drag.was.id, {points: drag.now.points});
      this.onBusy(); this.redraw();
    } else if (draft && press) {
      const p = draft.points, n = p.length;
      if (draft.tool === 'brush') { if (n > 2) this.finish({...draft, points: thin(p.map(q => this.xy(q, true))).map(i => p[i])}); else this.draft = null; return; }
      if (Clicks[draft.tool] === 1) return this.finish(draft.tool === 'long' || draft.tool === 'short' ? this.position(draft) : draft.tool === 'text' ? {...draft, text: 'Text'} : draft);
      // The first press only sets the start, unless it was dragged to the end. The same place twice is not a line yet
      const [a, b] = [this.xy(p[n - 2]), this.xy(p[n - 1])];
      if (n === 2 && Math.hypot(a[0] - b[0], a[1] - b[1]) < 3 || n === 2 && still && !this.second) { this.second = true; return; }
      this.second = false;
      if (n < Clicks[draft.tool]) { p.push(this.beside(p, at)); useDraw.setState({step: n}); this.redraw(); } else this.finish(draft);
    } else if (press && still && !this.mine) { const d = this.around(press); useDraw.setState({selected: d?.id ?? null}); }
  };
  /** The first place of the draft was clicked, so the next click ends the line */
  private second = false;
  /** A position starts with a stop an eighth of the chart away, and a target twice as far */
  private position(d: Drawing): Drawing {
    const {width, height} = this.h.size(), [t, entry] = d.points[0], y = this.h.y(entry), risk = Math.max(this.h.tick() * 2, Math.abs(this.h.priceAt(y - height * 0.12) - this.h.priceAt(y))), side = d.tool === 'long' ? 1 : -1, end = this.time(this.place(t) + Math.max(6, Math.round(width * 0.16 / this.h.gap())));
    return {...d, points: [d.points[0], [end, this.round(entry + side * 2 * risk)], [end, this.round(entry - side * risk)]]};
  }
  private cancel() { const was = this.draft || this.drag; this.draft = this.drag = this.press = null; this.second = false; if (was) { useDraw.setState({step: 0}); this.onBusy(); this.redraw(); } }
  private menu = (e: MouseEvent) => {
    if (this.busy || this.mine && (e as PointerEvent).pointerType === 'touch') { e.preventDefault(); e.stopPropagation(); if (this.draft) this.cancel(); else if (!this.drag) take(null); return; }
    const at = this.local(e);
    this.under = this.inside(at) ? this.find(at, 6)?.d ?? this.around(at) ?? null : null;
    if (this.under) useDraw.setState({selected: this.under.id});
  };
  private key = (e: KeyboardEvent) => {
    if (e.defaultPrevented || document.querySelector('[role=dialog],[role=menu],[role=listbox]') || (e.target as HTMLElement).closest('input,textarea,select,[contenteditable]')) return;
    const {tool, selected, locked} = useDraw.getState(), symbol = this.h.symbol(), d = drawingsOf(symbol).find(x => x.id === selected), cmd = (e.metaKey || e.ctrlKey) && !e.altKey, done = () => e.preventDefault();
    if (e.key === 'Escape') { if (this.draft || this.drag) this.cancel(); else if (tool) take(null); else if (this.ruler) { this.ruler = null; this.redraw(); } else if (selected) useDraw.setState({selected: null}); else return; done(); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && d && !cmd) { done(); if (!d.locked && !locked) { this.cancel(); remove(symbol, d.id); } }
    else if (cmd && e.code === 'KeyZ') { done(); this.cancel(); (e.shiftKey ? redo : undo)(symbol); }
    else if (cmd && e.code === 'KeyY') { done(); this.cancel(); redo(symbol); }
    else if (cmd && e.code === 'KeyC' && d && !getSelection()?.toString()) { done(); this.copied = d; }
    else if (cmd && e.code === 'KeyV' && this.copied) { done(); this.clone(this.copied); }
    else if (e.altKey && !cmd && !e.metaKey && !e.ctrlKey) {
      const to = e.shiftKey ? ({KeyR: 'rect'} as const)[e.code as 'KeyR'] : ({KeyT: 'trend', KeyH: 'hline', KeyJ: 'hray', KeyV: 'vline', KeyF: 'fib'} as const)[e.code as 'KeyT'];
      if (to) { done(); take(to); }
    }
  };
  /** A copy a little below and to the right of the first */
  clone(d: Drawing) {
    const down = this.h.priceAt(0) - this.h.priceAt(24), by = Math.max(1, Math.round(16 / this.h.gap())), brush = d.tool === 'brush';
    const copy: Drawing = {...d, id: newId(), locked: false, points: d.points.map(([t, p]) => { const i = this.place(t); return [this.time(i + by) + (brush ? t - this.time(i) : 0), this.round(p - down)]; })};
    this.copied = copy;
    change(this.h.symbol(), l => [...l, copy], {selected: copy.id, hidden: false});
  }

  // ───── For the library ─────
  attached({requestUpdate}: {requestUpdate: () => void}) { this.redraw = requestUpdate; }
  private views = [{zOrder: () => 'top' as const, renderer: (): IPrimitivePaneRenderer => ({draw: target => target.useMediaCoordinateSpace(({context: c}) => { c.save(); this.draw(c); c.restore(); })})}];
  paneViews() { return this.views; }
  /** The library asks this for every move of the pointer. The answer sets the pointer's shape */
  hitTest(x: number, y: number) {
    const as = (cursorStyle: string, externalId: string) => ({cursorStyle, externalId, zOrder: 'top' as const});
    if (this.drag) return as(this.drag.handle < 0 ? 'grabbing' : 'crosshair', this.drag.was.id);
    if (useDraw.getState().tool || this.draft) return as('crosshair', 'drawing');
    const found = this.find([x, y], 6);
    this.hover = found?.d.id ?? null;
    return found && as('pointer', `${found.d.id} ${found.handle}`);
  }
  /** Prices and times of the chosen drawing on the axes, and always those of level and upright lines */
  private labels(time: boolean): ISeriesPrimitiveAxisView[] {
    const {selected} = useDraw.getState(), draft = this.draft && this.draft.tool !== 'brush' ? [this.draft] : [];
    if (!this.h.bars().length) return [];
    return [...this.list(), ...draft].flatMap(d => {
      const chosen = (d.id === selected && d.tool !== 'brush' && d.tool !== 'text') || d === this.draft, always = d.tool === (time ? 'vline' : 'hline') || (!time && d.tool === 'hray');
      if (!chosen && !always || d.tool === (time ? 'hline' : 'vline')) return [];
      const seen = new Set<number>();
      return d.points.filter(p => { const v = p[time ? 0 : 1]; return !seen.has(v) && seen.add(v); }).map(p => {
        const at = this.xy(p)[time ? 0 : 1], back = this.h.colour(d.ink);
        // Off the screen, the library would hold the label at the edge
        return {coordinate: () => at, visible: () => at >= 0 && at <= this.h.size()[time ? 'width' : 'height'], text: () => (time ? dayName(p[0]) + (this.h.frame() === 375 ? '' : `  ${clock(p[0])}`) : price(p[1])), textColor: () => this.h.colour('card'), backColor: () => back};
      });
    });
  }
  priceAxisViews() { return this.labels(false); }
  timeAxisViews() { return this.labels(true); }

  // ───── Drawing ─────
  private draw(c: Ctx) {
    if (!this.h.bars().length) return;
    const {selected} = useDraw.getState(), all = this.list();
    c.font = `600 12px ${this.h.font()}`;
    for (const d of [...all, ...(this.draft ? [this.draft] : []), ...(this.ruler ? [this.ruler] : [])]) this.shape(c, d);
    for (const d of all) this.watched(c, d);
    for (const d of all) if (d.id === selected || d.id === this.hover) this.marks(c, d, d.id === selected);
    if (this.draft && Clicks[this.draft.tool] > 1 && this.draft.tool !== 'measure') this.marks(c, this.draft, true);
  }
  /** A line with an alert goes on in dashes as far as the alert follows it, and is named */
  private watched(c: Ctx, d: Drawing) {
    const lines = this.lines(d), {width, height} = this.h.size(), ink = this.h.colour('signal');
    lines.forEach(([p, q], i) => {
      if (!this.alerted.has(`${d.id} ${i}`) || p[0] === q[0]) return;
      const [a, b] = p[0] < q[0] ? [p, q] : [q, p], k = (b[1] - a[1]) / (b[0] - a[0]), end: XY = [Math.max(width, b[0]), b[1] + k * (Math.max(width, b[0]) - b[0])];
      if (b[0] < width) { c.save(); c.strokeStyle = this.h.colour(d.ink); c.globalAlpha = 0.7; c.lineWidth = 1; c.setLineDash([5, 5]); this.stroke(c, b, end); c.restore(); }
      // Beside the right edge, or where the line leaves the chart before it
      let x = width - 46;
      if (k) for (const y of [14, height - 8]) { const at = b[0] + (y - b[1]) / k; if (at < x && at > a[0] && (k < 0) === (y === 14)) x = at; }
      const y = b[1] + k * (x - b[0]);
      if (x > Math.max(0, a[0]) && y > 0 && y < height) this.words(c, x, y - 7, 'Alert', ink);
    });
  }
  private marks(c: Ctx, d: Drawing, chosen: boolean) {
    const box = d.tool === 'text' && this.boxes.get(d.id);
    c.strokeStyle = this.h.colour(d.tool === 'text' ? 'accent' : d.ink); c.lineWidth = 1.5; c.setLineDash([]);
    if (box) { c.beginPath(); c.roundRect(box[0] - 6, box[1] - 5, box[2] + 12, box[3] + 10, 6); c.stroke(); }
    if (d.tool === 'brush') { const p = d.points.map(q => this.xy(q, true)); for (const q of [p[0], p[p.length - 1]]) this.dot(c, q, chosen); return; }
    for (const h of this.handles(d)) this.dot(c, h, chosen);
  }
  private dot(c: Ctx, [x, y]: XY, chosen: boolean) { c.fillStyle = this.h.colour('card'); c.lineWidth = chosen ? 2 : 1.5; c.beginPath(); c.arc(x, y, chosen ? 5 : 4, 0, 7); c.fill(); c.stroke(); }
  /** A line, cut to what is on the screen: dashes over a long way outside it would be slow */
  private stroke(c: Ctx, [x1, y1]: XY, [x2, y2]: XY) {
    const {width, height} = this.h.size(), dx = x2 - x1, dy = y2 - y1;
    let from = 0, to = 1;
    for (const [p, q] of [[-dx, x1 + 20], [dx, width + 20 - x1], [-dy, y1 + 20], [dy, height + 20 - y1]]) { if (!p) { if (q < 0) return; } else if (p < 0) from = Math.max(from, q / p); else to = Math.min(to, q / p); }
    if (from > to) return;
    c.beginPath(); c.moveTo(x1 + from * dx, y1 + from * dy); c.lineTo(x1 + to * dx, y1 + to * dy); c.stroke();
  }
  private words(c: Ctx, x: number, y: number, text: string, color: string) { c.setLineDash([]); c.lineJoin = 'round'; c.strokeStyle = this.h.colour('card'); c.lineWidth = 4; c.strokeText(text, x, y); c.fillStyle = color; c.fillText(text, x, y); }
  private pill(c: Ctx, x: number, y: number, rows: string[], color: string) {
    const {width, height} = this.h.size(), w = Math.max(...rows.map(r => c.measureText(r).width)) + 20, h = rows.length * 17 + 8, l = clamp(x - w / 2, 4, Math.max(4, width - w - 4)), t = clamp(y, 4, Math.max(4, height - h - 4));
    c.beginPath(); c.roundRect(l, t, w, h, Math.min(11, h / 2)); c.fillStyle = this.h.colour('card'); c.fill(); c.fillStyle = color + '2b'; c.fill();
    c.fillStyle = color; c.textAlign = 'center'; rows.forEach((r, i) => c.fillText(r, l + w / 2, t + 17 + i * 17)); c.textAlign = 'left';
  }
  private shape(c: Ctx, d: Drawing) {
    const ink = this.h.colour(d.ink), p = d.points.map(q => this.xy(q, d.tool === 'brush')), [a, b] = p, style = () => { c.strokeStyle = ink; c.lineWidth = d.width; c.lineCap = 'round'; c.lineJoin = 'round'; c.setLineDash(d.dash === 1 ? [d.width * 3 + 2, d.width * 2 + 3] : d.dash === 2 ? [0.1, d.width * 2 + 2] : []); };
    style();
    if (d.tool === 'text') {
      c.font = `600 ${11 + d.width * 2}px ${this.h.font()}`;
      const size = 11 + d.width * 2, text = d.text || ' ';
      this.boxes.set(d.id, [a[0], a[1] - size / 2, c.measureText(text).width, size]);
      this.words(c, a[0], a[1] + size * 0.36, text, ink);
      c.font = `600 12px ${this.h.font()}`;
      return;
    }
    if (d.tool === 'brush') {
      c.beginPath(); c.moveTo(...a);
      for (let i = 1; i < p.length - 1; i++) c.quadraticCurveTo(...p[i], (p[i][0] + p[i + 1][0]) / 2, (p[i][1] + p[i + 1][1]) / 2);
      c.lineTo(...p[p.length - 1]); c.stroke();
      return;
    }
    if (d.tool === 'measure') return this.measure(c, d, a, b);
    if (d.tool === 'long' || d.tool === 'short') return p[2] && this.trade(c, d, a, b, p[2]);
    const lines = this.lines(d);
    if (d.tool === 'rect') { c.fillStyle = ink + '1f'; c.fillRect(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])); }
    if (d.tool === 'channel' && lines[1]) {
      const [[q, r], [s, t]] = lines;
      c.fillStyle = ink + '1a'; c.beginPath(); c.moveTo(...q); c.lineTo(...r); c.lineTo(...t); c.lineTo(...s); c.fill();
      c.save(); c.globalAlpha = 0.6; c.lineWidth = 1; c.setLineDash([5, 5]); this.stroke(c, [q[0], (q[1] + s[1]) / 2], [r[0], (r[1] + t[1]) / 2]); c.restore();
    }
    if (d.tool === 'fib') {
      const [way, ...levels] = lines, inner = levels.slice(0, 7);
      for (let i = 0; i < inner.length - 1; i++) { c.fillStyle = ink + (i % 2 ? '0d' : '1a'); const y = inner[i][0][1]; c.fillRect(inner[i][0][0], y, inner[i][1][0] - inner[i][0][0], inner[i + 1][0][1] - y); }
      c.save(); c.globalAlpha = 0.5; c.lineWidth = 1; c.setLineDash([4, 4]); this.stroke(c, ...way); c.restore();
      const [from, to] = [d.points[0][1], d.points[1][1]], tall = Math.abs(a[1] - b[1]) > 90;
      levels.forEach(([q, r], i) => {
        style(); c.globalAlpha = [0, 6].includes(i) ? 1 : 0.75; this.stroke(c, q, r); c.globalAlpha = 1;
        if (tall || [0, 3, 6].includes(i)) this.words(c, Math.max(q[0], 0) + 6, q[1] - 5, `${Levels[i]}   ${price(to + (from - to) * Levels[i])}`, ink);
      });
      return;
    }
    for (const [q, r] of lines) this.stroke(c, q, r);
    if (d.tool === 'arrow') {
      const turn = Math.atan2(b[1] - a[1], b[0] - a[0]), size = 7 + d.width * 2.5;
      if (a[0] === b[0] && a[1] === b[1]) return;
      c.setLineDash([]); c.beginPath();
      for (const side of [-0.5, 0.5]) { c.moveTo(...b); c.lineTo(b[0] - size * Math.cos(turn + side), b[1] - size * Math.sin(turn + side)); }
      c.stroke();
    }
  }
  private measure(c: Ctx, d: Drawing, a: XY, b: XY) {
    const [[t1, p1], [t2, p2]] = d.points, up = p2 >= p1, ink = this.h.colour(up ? 'up' : 'down'), l = Math.min(a[0], b[0]), w = Math.abs(b[0] - a[0]), mx = l + w / 2, my = (a[1] + b[1]) / 2, n = this.place(t2) - this.place(t1), minutes = Math.abs(t2 - t1) / 60;
    c.fillStyle = ink + '26'; c.fillRect(l, Math.min(a[1], b[1]), w, Math.abs(b[1] - a[1]));
    c.strokeStyle = ink; c.lineWidth = 1.5; c.setLineDash([]);
    const head = ([x, y]: XY, dx: number, dy: number) => { c.beginPath(); c.moveTo(x - 5 * (dx || 1), y - 5 * (dy || 1)); c.lineTo(x, y); c.lineTo(x + 5 * (dx ? -dx : 1), y + 5 * (dy ? -dy : 1)); c.stroke(); };
    this.stroke(c, [mx, a[1]], [mx, b[1]]); this.stroke(c, [a[0], my], [b[0], my]);
    if (Math.abs(a[1] - b[1]) > 12) head([mx, b[1]], 0, Math.sign(b[1] - a[1]));
    if (w > 12) head([b[0], my], Math.sign(b[0] - a[0]), 0);
    const span = this.h.frame() === 375 ? plural(Math.round(minutes / 1440), 'day') : dateOf(t1) === dateOf(t2) ? `${minutes >= 60 ? `${Math.floor(minutes / 60)}h ` : ''}${minutes % 60}m` : plural(Math.round(Math.abs(Math.floor(t2 / Day) - Math.floor(t1 / Day))), 'day');
    this.pill(c, mx, up ? b[1] - 52 : b[1] + 10, [`${signed(p2 - p1)} (${pct((p2 - p1) / p1 * 100)})`, `${plural(Math.abs(n), 'candle')}, ${span}`], ink);
  }
  private trade(c: Ctx, d: Drawing, a: XY, b: XY, s: XY) {
    const up = this.h.colour('up'), down = this.h.colour('down'), w = Math.max(b[0], a[0] + 6) - a[0], [entry, target, stop] = d.points.map(q => q[1]), mx = a[0] + w / 2, risk = Math.abs(entry - stop), {selected} = useDraw.getState(), top = b[1] < a[1];
    c.setLineDash([]);
    for (const [y, ink] of [[b[1], up], [s[1], down]] as const) { c.fillStyle = ink + '2e'; c.fillRect(a[0], Math.min(a[1], y), w, Math.abs(y - a[1])); c.strokeStyle = ink; c.lineWidth = 2; this.stroke(c, [a[0], y], [a[0] + w, y]); }
    c.strokeStyle = this.h.colour('text'); c.lineWidth = 1.5; this.stroke(c, a, [a[0] + w, a[1]]);
    // The prices show while it is chosen or under the pointer, and where there is room for them
    if (d.id !== selected && d.id !== this.hover && w < 150) return;
    this.pill(c, mx, top ? b[1] - 30 : b[1] + 5, [`Target ${price(target)} (${f2(Math.abs(target - entry) / entry * 100)}%)`], up);
    this.pill(c, mx, top ? s[1] + 5 : s[1] - 30, [`Stop ${price(stop)} (${f2(risk / entry * 100)}%)`], down);
    this.pill(c, mx, a[1] - 12.5, [`${d.tool === 'long' ? 'Long' : 'Short'} ${price(entry)}   Reward / risk ${f2(Math.abs(target - entry) / (risk || 1))}`], this.h.colour('text'));
  }
}
