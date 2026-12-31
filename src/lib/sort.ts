// Sorting a list by one or by several things
export interface By { name: string; down: boolean }
export interface Sortable<T> { name: string; value: (x: T) => number | string }
const compare = (a: number | string, b: number | string) => (a < b ? -1 : a > b ? 1 : 0);
/** The first one decides, and the next ones where it is equal. With `together` all count the same: every item gets its place in each,
 *  and the best average place is first. `last` puts some items after the others, whatever the order */
export function sorted<T>(items: T[], columns: Sortable<T>[], by: By[], together = false, last?: (x: T) => number): T[] {
  const keys = by.flatMap(b => { const c = columns.find(x => x.name === b.name); return c ? [{down: b.down ? -1 : 1, values: items.map(c.value)}] : []; });
  const after = items.map(x => last?.(x) ?? 0), place = new Float64Array(items.length);
  if (together && keys.length > 1) for (const {down, values} of keys) {
    // Only items of the same group compete, and equal ones share their middle place
    const order = values.map((_, i) => i).sort((a, b) => after[a] - after[b] || compare(values[a], values[b]) * down);
    for (let i = 0, j; i < order.length; i = j) { for (j = i + 1; j < order.length && after[order[j]] === after[order[i]] && values[order[j]] === values[order[i]]; ) j++; for (let k = i; k < j; k++) place[order[k]] += (i + j - 1) / 2; }
  }
  return items.map((_, i) => i).sort((a, b) => { let d = after[a] - after[b] || place[a] - place[b]; for (let k = 0; !d && k < keys.length; k++) d = compare(keys[k].values[a], keys[k].values[b]) * keys[k].down; return d || a - b; }).map(i => items[i]);
}
/** A click on a heading: sorts by it alone, or turns it round if it is already used. `add` (Shift) keeps the others */
export const clicked = (by: By[], name: string, down: boolean, add: boolean): By[] =>
  by.some(b => b.name === name) ? by.map(b => (b.name === name ? {name, down: !b.down} : b)) : add ? [...by, {name, down}] : [{name, down}];
