// Draws the indicators: on the prices, or each in a pane of its own under them.
// Only the candles in view are drawn, straight from the calculated values, so many indicators stay smooth on years of candles.
import {type IChartApi, type IPriceLine, type IPrimitivePaneRenderer, type ISeriesApi, type ISeriesPrimitive, LineSeries, LineStyle, type Time, type UTCTimestamp} from 'lightweight-charts';
import {type Around, calculate, type Ink, periodOf, type Study, studyOf} from '@/engine/indicators';
import type {Bar} from '@/engine/rules.js';
import {type Added, lookOf, twoColours, useIndicators} from '@/lib/indicators';

type Ctx = CanvasRenderingContext2D;
export interface Host { gap: () => number; x: (bar: number) => number; colour: (name: string) => string; /** The price scale is held to one day */ held: () => boolean }
interface Pane { series: ISeriesApi<'Line'>; levels: IPriceLine[]; drawn: string }
export interface Item { a: Added; study: Study; key: string; lines: Float64Array[]; redo: () => void; /** 1 where a line starts again */ cuts: Uint8Array | null; shifts: number[]; pane: Pane | null }
/** The RSI that the strategy's filter uses, shown in the same way */
export const FilterId = '#filter';
const Big = new Intl.NumberFormat('en-IN', {notation: 'compact', maximumFractionDigits: 2});
export const written = (s: Study, v: number) => (s.big ? Big.format(v) : v.toLocaleString('en-IN', {minimumFractionDigits: s.digits ?? 2, maximumFractionDigits: s.digits ?? 2})).replace('-', '−');

export class StudyLayer {
  items: Item[] = [];
  /** How far down each pane starts, by its indicator */
  tops: Record<string, number> = {};
  onLayout: () => void = () => {};
  private bars: Bar[] = []; private pressed = false; private stop = new AbortController();

  constructor(el: HTMLElement, private chart: IChartApi, private candles: ISeriesApi<'Candlestick'>, private h: Host) {
    candles.attachPrimitive(this.layer(() => this.items.filter(i => !i.study.pane), candles, (from, to) => this.near(from, to)));
    // A line between two panes was moved: keep the new heights
    el.addEventListener('pointerdown', () => { this.pressed = true; }, {signal: this.stop.signal, capture: true});
    addEventListener('pointerup', () => { if (this.pressed) { this.pressed = false; setTimeout(() => this.keep()); } }, {signal: this.stop.signal, capture: true});
  }
  destroy() { this.stop.abort(); }

  /** Call before the candles are replaced: old times must not stay on the time scale */
  lift() { for (const {pane} of this.items) pane?.series.setData([]); }
  set(list: Added[], bars: Bar[], around: Around) {
    const old = new Map(this.items.map(i => [i.a.id, i])), same = this.bars === bars, last = bars[bars.length - 1];
    this.bars = bars;
    const next = list.map((a): Item => {
      const study = studyOf(a.kind), was = old.get(a.id), key = JSON.stringify([a.kind, a.params, around.frame]);
      old.delete(a.id);
      const pane = was?.pane ?? null;
      if (same && was?.key === key && (was.lines[0].length || a.hidden)) return {...was, a, pane};
      const shifts = study.lines.map(l => l.shift?.(a.params) ?? 0);
      if (a.hidden) return {a, study, key, lines: study.lines.map(() => new Float64Array()), redo() {}, cuts: null, shifts, pane};
      const period = study.restart?.(a.params), cuts = period ? new Uint8Array(bars.length) : null;
      if (cuts) for (let i = 1, before = periodOf(bars[0][0], period!); i < bars.length; i++) { const own = periodOf(bars[i][0], period!); if (own !== before) cuts[i] = 1; before = own; }
      return {a, study, key, ...calculate(a.kind, a.params, bars, around), cuts, shifts, pane};
    });
    for (const i of old.values()) if (i.pane) this.chart.removeSeries(i.pane.series);          // its pane goes with it
    this.items = next;
    let fresh = old.size > 0;
    for (const i of next) if (i.study.pane) {
      if (!i.pane) { i.pane = this.open(i.a.id, i.study); fresh = true; }
      i.pane.series.setData([{time: last[0] as UTCTimestamp, value: 0}]);
    }
    if (fresh) this.size();
    this.dress();
  }
  /** The last candle changed */
  touch() { for (const i of this.items) i.redo(); }
  /** Lines at fixed values, in the colours of the theme */
  dress() {
    for (const {a, study, pane} of this.items) if (pane) {
      const at = study.levels?.(a.params) ?? [], color = this.h.colour('dim'), drawn = at.join() + color;
      if (pane.drawn === drawn) continue;
      pane.drawn = drawn;
      for (const l of pane.levels) pane.series.removePriceLine(l);
      pane.levels = at.map((price, i) => pane.series.createPriceLine({price, color: color + (at.length === 3 && i === 1 ? '50' : '90'), lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: false, title: ''}));
    }
  }
  /** The value a line shows at a candle */
  value(i: Item, line: number, bar: number) { const v = i.lines[line][bar - i.shifts[line]]; return v === undefined ? NaN : v; }
  /** What is under the pointer in a pane, and where that pane starts */
  under(pane: number, y: number) {
    const s = this.chart.panes()[pane]?.getSeries()[0], item = this.items.find(i => i.pane && i.pane.series === s);
    return item && {item, value: item.pane!.series.coordinateToPrice(y), top: this.top(pane)};
  }

  // ───── Panes ─────
  private top(pane: number) { let y = 0; for (let k = 0; k < pane; k++) y += this.chart.paneSize(k).height + 1; return y; }
  private open(id: string, study: Study): Pane {
    // The series only gives the pane its price scale, with one value that is not drawn. Everything in view is drawn below
    const series = this.chart.addSeries(LineSeries, {
      lineVisible: false, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, priceFormat: {type: 'custom', formatter: (v: number) => written(study, v), minMove: study.big ? 1 : 10 ** -(study.digits ?? 2)},
      autoscaleInfoProvider: () => this.range(id),
    }, this.chart.panes().length);
    series.priceScale().applyOptions({scaleMargins: {top: 0.14, bottom: 0.1}});
    series.attachPrimitive(this.layer(() => this.items.filter(i => i.a.id === id), series));
    return {series, levels: [], drawn: ''};
  }
  private size() {
    const {heights} = useIndicators.getState(), panes = this.chart.panes();
    panes[0].setStretchFactor(1);
    for (const {a, pane} of this.items) if (pane) pane.series.getPane().setStretchFactor(heights[a.id] ?? 0.24);
  }
  private keep() {
    const main = this.chart.panes()[0]?.getStretchFactor(), {heights} = useIndicators.getState(), next: Record<string, number> = {};
    let moved = false;
    for (const {a, pane} of this.items) if (pane) { const h = +(pane.series.getPane().getStretchFactor() / main).toFixed(4); if (Math.abs(h - (heights[a.id] ?? 0.24)) > 0.002) moved = true; next[a.id] = h; }
    if (moved) useIndicators.setState({heights: next});
  }
  /** Called while drawing, because only then are the heights certain */
  private look() {
    const tops: Record<string, number> = {};
    for (const {a, pane} of this.items) if (pane) tops[a.id] = this.top(pane.series.getPane().paneIndex());
    if (JSON.stringify(tops) === JSON.stringify(this.tops)) return;
    this.tops = tops;
    queueMicrotask(() => this.onLayout());
  }

  // ───── What fits on the price scale ─────
  private span(shift = 0): [number, number] | null {
    const r = this.chart.timeScale().getVisibleLogicalRange();
    return r && [Math.max(0, Math.floor(r.from) - 1 - shift), Math.min(this.bars.length - 1, Math.ceil(r.to) + 1 - shift)];
  }
  private range(id: string) {
    const i = this.items.find(x => x.a.id === id);
    if (!i) return null;
    let lo = Infinity, hi = -Infinity;
    i.lines.forEach((v, k) => {
      const s = this.span(i.shifts[k]);
      if (!s || !v.length || lookOf(i.a, k).off) return;
      for (let n = s[0]; n <= s[1]; n++) { if (v[n] < lo) lo = v[n]; if (v[n] > hi) hi = v[n]; }
      if (twoColours(i.a, k)) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
    });
    for (const l of i.study.levels?.(i.a.params) ?? []) { lo = Math.min(lo, l); hi = Math.max(hi, l); }
    if (!(lo <= hi)) { lo = 0; hi = 1; }
    if (lo === hi) { const d = Math.abs(lo) * 0.01 || 1; lo -= d; hi += d; }
    return {priceRange: {minValue: lo, maxValue: hi}};
  }
  /** Lines close to the candles are kept in view. One far away, such as a slow average, must not flatten the candles */
  private near(from: number, to: number) {
    const a = Math.max(0, Math.floor(from)), b = Math.min(this.bars.length - 1, Math.ceil(to));
    if (this.h.held() || b - a > 3000 || b < a) return null;
    let low = Infinity, high = -Infinity;
    for (let n = a; n <= b; n++) { low = Math.min(low, this.bars[n][3]); high = Math.max(high, this.bars[n][2]); }
    const room = (high - low) * 0.25;
    let lo = low, hi = high;
    for (const i of this.items) if (!i.study.pane) i.lines.forEach((v, k) => {
      if (!v.length || lookOf(i.a, k).off) return;
      for (let n = Math.max(0, a - i.shifts[k]), end = Math.min(v.length - 1, b - i.shifts[k]); n <= end; n++) { if (v[n] < lo && v[n] >= low - room) lo = v[n]; if (v[n] > hi && v[n] <= high + room) hi = v[n]; }
    });
    return {priceRange: {minValue: lo, maxValue: hi}};
  }

  // ───── Drawing ─────
  private layer(items: () => Item[], series: ISeriesApi<'Line'> | ISeriesApi<'Candlestick'>, autoscale?: (from: number, to: number) => {priceRange: {minValue: number; maxValue: number}} | null): ISeriesPrimitive<Time> {
    const y = (v: number) => series.priceToCoordinate(v) as number | null;
    const view = (zOrder: 'bottom' | 'normal', draw: (c: Ctx, i: Item, y: (v: number) => number) => void) => ({
      zOrder: () => zOrder,
      renderer: (): IPrimitivePaneRenderer => ({draw: target => target.useMediaCoordinateSpace(({context: c}) => {
        if (zOrder === 'normal') this.look();
        const own = items().filter(i => !i.a.hidden && i.lines[0].length === this.bars.length);
        if (!own.length || y(1) === null) return;
        c.save(); c.lineJoin = 'round'; c.lineCap = 'round';
        for (const i of own) draw(c, i, y as (v: number) => number);
        c.restore();
      })}),
    });
    const views = [view('bottom', (c, i, y) => this.fills(c, i, y)), view('normal', (c, i, y) => i.study.lines.forEach((_, k) => this.line(c, i, k, y)))];
    const label = (i: Item, k: number) => ({
      coordinate: () => { const v = i.lines[k][i.lines[k].length - 1]; return v === v ? y(v) ?? -100 : -100; }, text: () => written(i.study, i.lines[k][i.lines[k].length - 1]),
      textColor: () => this.h.colour('card'), backColor: () => { const v = i.lines[k], n = v.length - 1; return this.h.colour(twoColours(i.a, k) ? (i.study.lines[k].as === 'turns' ? v[n] < v[n - 1] : i.study.lines[k].as === 'volume' ? this.bars[n][4] < this.bars[n][1] : v[n] < 0) ? 'down' : 'up' : lookOf(i.a, k).ink); }, visible: () => { const v = i.lines[k][i.lines[k].length - 1]; return v === v; },
    });
    return {
      updateAllViews() {}, paneViews: () => views, ...(autoscale && {autoscaleInfo: autoscale}),
      // The newest value of the first line, beside the scale of its own pane
      priceAxisViews: () => items().filter(i => i.study.pane && !i.a.hidden && i.lines[0].length).flatMap(i => { const k = i.study.lines.findIndex((_, n) => !lookOf(i.a, n).off); return k < 0 ? [] : [label(i, k)]; }),
    };
  }
  /** How many candles share one pixel */
  private stride = () => Math.max(1, Math.floor(1 / this.h.gap()));
  private fills(c: Ctx, i: Item, y: (v: number) => number) {
    const gap = this.h.gap(), x0 = this.h.x(0), levels = i.study.pane ? i.study.levels?.(i.a.params) ?? [] : [];
    if (levels.length > 1) { const a = y(levels[0]), b = y(levels[levels.length - 1]); c.fillStyle = this.h.colour(lookOf(i.a, 0).ink) + '10'; c.fillRect(0, a, this.chart.timeScale().width(), b - a); }
    for (const {of: [p, q], turn} of i.study.fills ?? []) {
      if (lookOf(i.a, p).off || lookOf(i.a, q).off) continue;
      const a = i.lines[p], b = i.lines[q], shift = i.shifts[p], s = this.span(shift), step = this.stride(), flat = i.study.lines[p].as === 'level';
      if (!s) continue;
      const paint = (from: number, to: number, ink: Ink) => {
        c.fillStyle = this.h.colour(ink) + (turn ? '22' : '12'); c.beginPath();
        if (flat) { c.fillRect(x0 + (from - 0.5) * gap, y(a[from]), (to - from + 1) * gap, y(b[from]) - y(a[from])); return; }
        for (let n = from; n <= to; n += step) c.lineTo(x0 + (n + shift) * gap, y(a[n]));
        for (let n = to - (to - from) % step; n >= from; n -= step) c.lineTo(x0 + (n + shift) * gap, y(b[n]));
        c.fill();
      };
      const side = (n: number) => (a[n] !== a[n] || b[n] !== b[n] ? 0 : turn && a[n] < b[n] ? -1 : 1), ink = (d: number): Ink => (turn ? (d > 0 ? 'up' : 'down') : lookOf(i.a, p).ink);
      let from = s[0], now = side(from);
      for (let n = from + 1; n <= s[1] + 1; n++) {
        const d = n > s[1] ? 0 : side(n), cut = n <= s[1] && (i.cuts?.[n] || (flat && (a[n] !== a[n - 1] || b[n] !== b[n - 1])));
        if (d === now && !cut && n <= s[1]) continue;
        if (now) paint(from, turn && d && !cut ? n : n - 1, ink(now));       // a cloud that changes colour has no gap
        from = n; now = d;
      }
    }
  }
  private line(c: Ctx, i: Item, k: number, y: (v: number) => number) {
    const look = lookOf(i.a, k), v = i.lines[k], shift = i.shifts[k], s = this.span(shift), as = i.study.lines[k].as ?? 'line', gap = this.h.gap(), x0 = this.h.x(0) + shift * gap, step = this.stride();
    if (look.off || !s || s[1] < s[0]) return;
    const color = this.h.colour(look.ink), [from, to] = s;
    c.strokeStyle = c.fillStyle = color; c.lineWidth = look.width * 0.8; c.setLineDash(look.dash === 1 ? [6, 5] : look.dash === 2 ? [0.1, 4.5] : []);
    if (as === 'line') {
      let open = false;
      c.beginPath();
      if (step === 1) for (let n = from; n <= to; n++) {
        const p = v[n];
        if (p !== p) { open = false; continue; }
        if (open && !i.cuts?.[n]) c.lineTo(x0 + n * gap, y(p)); else c.moveTo(x0 + n * gap, y(p));
        open = true;
      } else for (let n = from - from % step; n <= to; n += step) {
        // Far out: from the lowest to the highest value of each pixel
        let lo = Infinity, hi = -Infinity;
        for (let m = n; m < n + step && m < v.length; m++) { if (v[m] < lo) lo = v[m]; if (v[m] > hi) hi = v[m]; }
        if (hi < lo) { open = false; continue; }
        const x = x0 + n * gap;
        if (open) c.lineTo(x, y(lo)); else c.moveTo(x, y(lo));
        c.lineTo(x, y(hi)); open = true;
      }
      c.stroke();
    } else if (as === 'level') {
      c.lineCap = 'butt'; c.beginPath();
      for (let n = from; n <= to;) {
        const p = v[n];
        let m = n + 1;
        while (m <= to && v[m] === p && !i.cuts?.[m]) m++;
        if (p === p) { const h = y(p), space = Math.min(2, (m - n) * gap * 0.05); c.moveTo(x0 + (n - 0.5) * gap + space, h); c.lineTo(x0 + (m - 0.5) * gap - space, h); }
        n = m;
      }
      c.stroke(); c.lineCap = 'round';
      // Named at their right end, or at the edge of the chart
      const end = v[to];
      if (end === end && gap * 375 > 60 && i.study.lines.length > 2) { c.font = '600 10.5px ' + getComputedStyle(document.body).fontFamily; const x = Math.min(x0 + (to + 0.5) * gap, this.chart.timeScale().width()) - 4, w = c.measureText(i.study.lines[k].name).width; c.fillText(i.study.lines[k].name, x - w, y(end) - 4); }
    } else if (as === 'dots') {
      const r = Math.min(2.2, Math.max(0.6, gap * 0.22)) * (look.width / 2);
      c.beginPath();
      for (let n = from; n <= to; n += step) if (v[n] === v[n]) { const x = x0 + n * gap, h = y(v[n]); c.moveTo(x + r, h); c.arc(x, h, r, 0, 7); }
      c.fill();
    } else if (as === 'above' || as === 'below') {
      const r = Math.min(4, gap * 0.42) * (look.width / 2), d = as === 'above' ? -1 : 1;
      if (gap < 1.5) return;
      c.beginPath();
      for (let n = from; n <= to; n++) if (v[n] === v[n]) { const x = x0 + n * gap, h = y(v[n]) + d * 5; c.moveTo(x, h); c.lineTo(x - r, h + d * r * 1.5); c.lineTo(x + r, h + d * r * 1.5); c.closePath(); }
      c.fill();
    } else {
      const zero = y(0), wide = Math.max(1, gap * 0.66), up = this.h.colour('up'), down = this.h.colour('down');
      for (let n = from; n <= to; n += step) {
        let m = n;
        for (let j = n + 1; j < n + step && j < v.length; j++) if (Math.abs(v[j]) > Math.abs(v[m]) || v[m] !== v[m]) m = j;
        const p = v[m], before = v[m - 1];
        if (p !== p) continue;
        const b = this.bars[m], away = !(Math.abs(p) < Math.abs(before) && p * before > 0);
        c.fillStyle = as === 'volume' ? (b[4] >= b[1] ? up : down) + '99' : as === 'turns' ? (p < before ? down : up) + 'bb' : (p >= 0 ? up : down) + (away ? 'b0' : '58');
        const h = y(p), top = Math.min(h, zero), tall = Math.max(1, Math.abs(h - zero));
        c.fillRect(x0 + n * gap - wide / 2, top, wide, tall);
      }
    }
    c.setLineDash([]);
  }
}
