// Alerts inside the website on this Mac, until the online engine is set up. They work while the Mac is awake and the website runs.
import {mkdirSync} from 'node:fs';
import type {Market} from '../market';
import {folder, Store} from './db';
import {Engine} from './engine';
export async function localAlerts(path: string, market: () => Promise<Market>, botToken: () => Promise<string | undefined>) {
  mkdirSync(path, {recursive: true});
  const engine = new Engine({store: new Store(await folder(path)), market, botToken, where: 'mac'});
  await engine.load();
  void engine.run();
  return engine;
}
