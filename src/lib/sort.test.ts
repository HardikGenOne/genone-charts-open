import {expect, test} from 'bun:test';
import {clicked, sorted} from './sort';
const items = [{s: 'A', n: 70, w: 30}, {s: 'B', n: 60, w: 50}, {s: 'C', n: 5, w: 100}, {s: 'D', n: 60, w: 40}, {s: 'E', n: 10, w: 20}], columns = [{name: 'Trades', value: (x: typeof items[0]) => x.n}, {name: 'Win', value: (x: typeof items[0]) => x.w}];
const names = (by: [string, boolean][], together = false, last?: (x: typeof items[0]) => number) => sorted(items, columns, by.map(([name, down]) => ({name, down})), together, last).map(x => x.s).join('');
test('one after the other, or all together', () => {
  expect(names([['Trades', true]])).toBe('ABDEC');
  expect(names([['Trades', true], ['Win', true]])).toBe('ABDEC');
  expect(names([['Trades', true], ['Win', false]])).toBe('ADBEC');
  // Places: A 1 and 4, B 2.5 and 2, C 5 and 1, D 2.5 and 3, E 4 and 5
  expect(names([['Trades', true], ['Win', true]], true)).toBe('BADCE');
  expect(names([['Trades', true], ['Win', true]], true, x => +(x.s === 'B')).endsWith('B')).toBe(true);
  expect(names([['Gone', true]])).toBe('ABCDE');
});
test('clicks on the headings', () => {
  const a = clicked([], 'Trades', true, false), b = clicked(a, 'Win', true, true);
  expect(b).toEqual([{name: 'Trades', down: true}, {name: 'Win', down: true}]);
  expect(clicked(b, 'Win', true, false)).toEqual([{name: 'Trades', down: true}, {name: 'Win', down: false}]);
  expect(clicked(b, 'PF', true, false)).toEqual([{name: 'PF', down: true}]);
});
