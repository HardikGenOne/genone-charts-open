# GenOne Charts

Charts, backtests, alerts and paper trading for Indian stocks, in the browser. Built around the Central Pivot Range (CPR), with 50+ indicators, drawing tools and your own strategies in Python, which also runs in the browser.

You can try it in a minute. The demo has 40 invented companies with made-up prices that move every two seconds, so it needs no data, no account and no keys. Only paper trading and alerts on your phone need the full setup.

![A chart with the CPR and one of the strategy's trades](docs/images/chart.png)

## Try the demo

Install [Bun](https://bun.sh) 1.3 or newer, then:

```bash
git clone https://github.com/HardikGenOne/genone-charts-open.git
cd genone-charts-open
bun install
bun run demo
```

Open http://localhost:4610.

## What it does

- **Charts** from 5 minutes to 1 day, with the CPR of every day, untouched ("virgin") CPRs, volume and live candles.
- **Five CPR strategies** drawn on the chart, trade by trade: break and retest, trend pullback, narrow CPR breakout, wide CPR fade and virgin CPR. Every setting can be changed and the result is recalculated at once.
- **Backtests over all stocks**, in several browser workers at a time, with costs, long and short, profit factor per stock and an Excel export.
- **Python strategies**: write `on_candle(c, day)` in the editor on the chart and run it on one stock or on all of them. Python runs in the browser through [Pyodide](https://pyodide.org), and a mistake is marked at its line.
- **Indicators**: 50+, among them moving averages, RSI, MACD, Supertrend, VWAP, Bollinger Bands, Ichimoku and pivots.
- **Drawing tools**: trend lines, channels, Fibonacci, rectangles, long and short positions, brush, text and measure.
- **Alerts** on a price, a CPR line, RSI, a moving average or a line you drew, sent to Telegram by a small server of its own.
- **Paper trading**: pretend trades at real prices with stop, target and all Indian taxes and charges. Nothing in this code can reach a broker.
- **Financials** pages for each company.
- **Light and dark**, on a computer, tablet or phone.

| | |
|---|---|
| ![The market overview](docs/images/home.png) | ![A backtest over all stocks](docs/images/backtest.png) |
| ![The Python editor under a chart](docs/images/python.png) | <img src="docs/images/phone.png" width="260" alt="The chart on a phone, in the light theme"> |

All pictures show the demo's made-up companies and prices.

## A strategy in Python

```python
MAX_TRADES = 1
LAST_ENTRY = "12:20"
EXIT_AT = "15:10"


def on_candle(c, day):
    ...
```

`src/python/examples/` has two complete ones. The list of commands is beside the editor.

## How it is built

React, TypeScript and Tailwind, built with Vite. The server is small and runs the same code on your computer (`server/local.ts`, Bun) and on Cloudflare Workers (`server/worker.ts`).

| Folder | What it holds |
|---|---|
| `src/pages/`, `src/parts/`, `src/ui/` | The pages and their pieces |
| `src/chart/` | The price chart, drawing on it and the indicators' lines |
| `src/engine/` | The trading rules of the built-in strategies and every indicator |
| `src/python/` | Python in the browser: filling orders, running your code in the background, the examples |
| `src/demo/` | The made-up market, and answers to the page's questions from it |
| `src/lib/` | Data, live prices, settings, runs |
| `server/data.ts`, `server/market.ts` | The only code that knows where stock files are and that handles the price API's token |
| `server/login.ts`, `server/guesses.ts` | The owner's login, and counting wrong tries |
| `server/alerts/` | The alerts and paper trading engine, with its own database and server |

**The owner and guests.** Without a login the server gives out only the pages and refuses all real data, and the browser makes the demo market itself. The password never leaves the browser: it is turned into a proof with PBKDF2, and the server keeps only a hash of that.

## Your own data

The code comes without any prices, financials or logos, because those belong to others. [docs/data.md](docs/data.md) describes the files and the price API it expects. With them in place, `bun run build` and `bun run start` open the site at http://localhost:4600 with everything unlocked for you.

The `.command` files are for a Mac: double-click one to save a token or login in the Keychain. On other systems, put these in a file called `.env`, which git ignores:

| Name | What it is |
|---|---|
| `MARKET_API_BASE_URL`, `MARKET_API_TOKEN` | The price API |
| `TELEGRAM_BOT_TOKEN` | For alerts on your phone |
| `ALERTS_API_BASE_URL`, `ALERTS_API_TOKEN` | The alerts engine, once it runs on a server |
| `OWNER_LOGIN` | The login's hash |

To put it online, enter your own bucket and addresses in `wrangler.jsonc`, save the tokens with `bunx wrangler secret put`, and run `bun run deploy`. `render.yaml` sets up the alerts engine on Render, with a Postgres database.

## Tests

```bash
bun run test
```

They cover the login and what a guest can reach, the demo market, alerts, paper trades, indicators, drawings and Python.

## Good to know

This is a tool for learning and research, not investment advice. A backtest shows the past and says nothing certain about the future. Check the terms of any data source before you use it here.

## Licence and credits

The code is under the [MIT licence](LICENSE).

The charts are made with [Lightweight Charts™](https://github.com/tradingview/lightweight-charts), Copyright (c) TradingView, Inc., https://www.tradingview.com/, under the Apache License 2.0. GenOne Charts is not connected with TradingView. Python in the browser is [Pyodide](https://pyodide.org), under the Mozilla Public License 2.0. The other packages keep their own licences, listed in their folders after `bun install`.
