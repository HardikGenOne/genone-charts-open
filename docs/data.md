# Using your own data

The repository contains no prices. The demo makes up its own market in the browser, so you can try everything without any data. To use real prices, make the files below from a source you are licensed to use and put them in `data/v1/` (git ignores that folder), or upload them to a private Cloudflare R2 bucket with `bun run upload`.

All times are seconds since 1970 plus 19,800, so that they read as Indian time.

| File | What it holds |
|---|---|
| `list.json` | `version` (change it whenever the candles change), `settings` and `defaults` of the built-in strategies, `cost` in % per trade, and `stocks` |
| `results.json` | The finished full run of the break and retest strategy: `counts` of trades per stock, `pct` (base64 of 32-bit floats, one result per trade) and `long` (base64 of bytes, 1 for a long) |
| `5min/CODE.bin` | One stock's days and 5-minute candles, gzip |
| `days.json`, `days/DATE-ID.json` | Optional. Days added after the stored files, one file per day for all stocks. The types are in `src/lib/days.ts` |
| `financials/CODE.json` | Optional. One company's statements, as in the type `Company` in `src/lib/data.ts` |

`src/demo/server.ts` makes a complete `list.json` and `results.json` for the demo, and is the best example to copy from.

## A candle file

After unzipping, all numbers are little-endian:

1. The length of the header, as an unsigned 32-bit number.
2. The header, as JSON: `symbol`, `tick` (the price step), `n` (number of candles), `jumps` (`[date, %]` of jumps above 20%) and `days`. A day is `[date, cpr_bottom, pivot, cpr_top, width_pct, base, narrower, wider, zones, start, end]`.
3. Six columns of `n` signed 32-bit numbers: time, open, high, low, close and volume. Each column is stored as all lowest bytes first, then the second ones and so on, which makes the file much smaller.

Times count 5-minute steps since the candle before. The close is the change from the close before, in hundredths of a rupee. The open is counted from the close before, the high from the higher of open and close, and the low down from the lower one. `unpack()` in `src/engine/rules.js` reads it.

## The market data API

Live candles and prices come from an API you run or have access to. Its address is `MARKET_API_BASE_URL` and its token `MARKET_API_TOKEN`. The server asks it for:

| Address | Answer |
|---|---|
| `/v1/stocks/SYMBOL/candles?interval=5m&from=2026-12-29&to=2026-12-30` | `candles` with `timestamp`, `session_date`, `open`, `high`, `low`, `close`, `volume` and `complete`, and `next_cursor` for the next page |
| `/v1/quotes?symbols=A,B` | `status` (`live`, `waiting` or `closed`) and `quotes` with `symbol`, `ltp`, `last_trade_timestamp` and `stale` |
| `/v1/stocks/SYMBOL/financials` | One company's statements |

`server/market.ts` is the only code that talks to it.
