import {readStock} from '@/lib/data';
import {detailsOf} from '@/lib/details';
import {type Filters, runOn, type Settings} from './rules.js';

export interface Task { i: number; url: string; name: string; settings: Settings; filters: Filters }
onmessage = async (e: MessageEvent<Task>) => {
  const {i, url, name, settings, filters} = e.data;
  try {
    const T = runOn(await readStock(url), name, settings, filters).trades;
    postMessage({i, pct: Float32Array.from(T, t => t.points / t.entry * 100), long: Uint8Array.from(T, t => +(t.side === 'Long')), details: detailsOf(T)});
  } catch (x) { postMessage({i, error: String(x)}); }
};
