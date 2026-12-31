// The indicators somebody added to the chart. They are the same on every stock and stay in this browser.
import {toast} from 'sonner';
import {create} from 'zustand';
import {persist} from 'zustand/middleware';
import {type Ink, type Params, paramsOf, startOf, type StudyId, studyOf} from '@/engine/indicators';
import {plural} from './format';
import {kept} from './site';

export interface Look { ink: Ink; width: number; dash: 0 | 1 | 2; /** This line is not drawn */ off?: boolean }
export interface Added { id: string; kind: StudyId; params: Params; /** Only what was changed, by the number of the line */ looks?: Record<number, Partial<Look>>; hidden?: boolean }
interface State {
  list: Added[]; /** Heights of the panes, as a share of the price chart's */ heights: Record<string, number>;
  /** The list to add from is open */ open: boolean; /** Whose settings are open */ editing: string | null;
}
export const MostPanes = 6, MostAll = 25;
const clean = (list: unknown): Added[] => (Array.isArray(list) ? list : []).filter(a => a && typeof a.id === 'string' && studyOf(a.kind)).map(a => ({...a, params: paramsOf(a.kind, a.params)}));
export const useIndicators = create<State>()(persist(() => ({list: [], heights: {}, open: false, editing: null}) as State, {
  name: kept('genone-indicators'), version: 1, partialize: ({list, heights}) => ({list, heights}) as State,
  // One that was saved by another version of the site must not stop the chart
  merge: (saved, now) => ({...now, ...(saved as Partial<State>), list: clean((saved as Partial<State> | undefined)?.list), heights: (saved as Partial<State> | undefined)?.heights ?? {}}),
}));
// Another tab changed them: take them over, or this tab would later write its older ones back
window.addEventListener('storage', e => { if (e.key === kept('genone-indicators')) void useIndicators.persist.rehydrate(); });
const setState = useIndicators.setState;

export const lookOf = (a: Added, line: number): Look => { const l = studyOf(a.kind).lines[line]; return {ink: l.ink, width: l.width ?? 2, dash: l.dash ?? 0, ...a.looks?.[line]}; };
/** Lines that come in the colours of rising and falling */
export const twoColours = (a: Added, line: number) => ['bars', 'turns', 'volume'].includes(studyOf(a.kind).lines[line].as ?? '');
/** On the chart: EMA 20 */
export const titleOf = (a: Added) => {
  const s = studyOf(a.kind), parts = s.inputs.filter(i => i.key !== 'source' && i.key !== 'low' && i.key !== 'high' && !(i.key === 'factor' && a.params.factor === 0) && !(i.key === 'type' && a.params.type === i.value)).map(i => (i.options ? (i.key === 'type' ? String(a.params[i.key]) : i.options.find(o => o[0] === a.params[i.key])![1].toLowerCase()) : a.params[i.key]));
  return [s.short ?? s.name, ...parts].join(' ');
};

const Free: Ink[] = ['signal', 'accent', 'tc', 'bc', 'up', 'down', 'dim', 'text'];
export function add(kind: StudyId): boolean {
  const {list} = useIndicators.getState(), s = studyOf(kind);
  if (s.pane && list.filter(a => studyOf(a.kind).pane).length >= MostPanes) { toast.error(`There is room for ${MostPanes} indicators under the prices. Remove one first`); return false; }
  if (list.length >= MostAll) { toast.error(`The chart holds ${plural(MostAll, 'indicator')}. Remove one first`); return false; }
  const a: Added = {id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), kind, params: startOf(kind)};
  // A second average gets a colour of its own
  if (!s.pane && s.lines.length === 1) { const used = new Set(list.filter(x => studyOf(x.kind).group === s.group).map(x => lookOf(x, 0).ink)); if (used.has(s.lines[0].ink)) { const ink = Free.find(i => !used.has(i)); if (ink) a.looks = {0: {ink}}; } }
  setState({list: [...list, a]});
  return true;
}
export const edit = (id: string, to: Partial<Added>) => setState(s => ({list: s.list.map(a => (a.id === id ? {...a, ...to} : a))}));
export const style = (a: Added, line: number, to: Partial<Look>) => edit(a.id, {looks: {...a.looks, [line]: {...a.looks?.[line], ...to}}});
/** Takes one off, and can put it back where it was */
export function drop(a: Added) {
  const at = useIndicators.getState().list.findIndex(x => x.id === a.id);
  setState(s => ({list: s.list.filter(x => x.id !== a.id), editing: s.editing === a.id ? null : s.editing}));
  toast(`${titleOf(a)} removed`, {action: {label: 'Undo', onClick: () => setState(s => (s.list.some(x => x.id === a.id) ? s : {list: s.list.toSpliced(at, 0, a)}))}});
}
export function dropAll() {
  const {list} = useIndicators.getState();
  setState({list: [], editing: null});
  toast(`${plural(list.length, 'indicator')} removed`, {action: {label: 'Undo', onClick: () => setState(s => ({list: [...list, ...s.list]}))}});
}
