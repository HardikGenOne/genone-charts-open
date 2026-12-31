// The alerts engine as a server of its own, for Render. Its settings are environment variables, see README.md.
import {createHash, timingSafeEqual} from 'node:crypto';
import {answerAlerts} from './api';
import {postgres, Store} from './db';
import {Engine} from './engine';
import {Plans} from './plans';
import {answerStrategies, setUpStrategies} from './strategies';

const {DATABASE_URL, ALERTS_API_TOKEN = '', MARKET_API_TOKEN, TELEGRAM_BOT_TOKEN, MARKET_API_BASE_URL, PORT = '10000'} = process.env;
const missing = Object.entries({DATABASE_URL, ALERTS_API_TOKEN, MARKET_API_TOKEN, MARKET_API_BASE_URL}).filter(x => !x[1]).map(x => x[0]);
if (missing.length) { console.error(`These settings are missing: ${missing.join(', ')}`); process.exit(1); }
if (ALERTS_API_TOKEN.length < 32) { console.error('ALERTS_API_TOKEN must have at least 32 letters. Make one with: openssl rand -hex 32'); process.exit(1); }

const db = await postgres(DATABASE_URL!), engine = new Engine({store: new Store(db), market: () => ({url: MARKET_API_BASE_URL, token: MARKET_API_TOKEN}), botToken: () => TELEGRAM_BOT_TOKEN, where: 'online', plans: Plans});
const hash = (s: string) => createHash('sha256').update(s).digest(), own = hash(`Bearer ${ALERTS_API_TOKEN}`);
let ready = false;
Bun.serve({
  port: +PORT, idleTimeout: 60,
  async fetch(request) {
    // For Render's health check and a cron job that keeps a free server awake. It tells nothing about the alerts
    if (new URL(request.url).pathname === '/health') return Response.json({ready, prices: engine.status});
    if (!timingSafeEqual(hash(request.headers.get('authorization') ?? ''), own)) return Response.json({error: 'token-refused'}, {status: 401});
    if (ready && /^\/strategies(\/|$)/.test(new URL(request.url).pathname)) return answerStrategies(request, db);
    return ready ? answerAlerts(request, engine) : Response.json({error: 'The server is starting. Try again in a moment'}, {status: 503});
  },
});
process.on('SIGTERM', () => { engine.stop(); setTimeout(() => process.exit(0), 1500); });
for (let n = 0; !ready; n++) try { await setUpStrategies(db); await engine.load(); ready = true; } catch (e) { console.error('The database is not ready:', (e as Error).message); await Bun.sleep(Math.min(30_000, 1000 * 2 ** n)); }
console.log('Alerts are running');
void engine.run();
