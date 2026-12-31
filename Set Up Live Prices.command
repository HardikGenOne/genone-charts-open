#!/bin/zsh
# Double-click to save or replace the token of the market data API. It goes into this Mac's Keychain, never into a file.
cd "${0:A:h}" || exit 1
name="GenOne Charts market API token"; base="$MARKET_API_BASE_URL"
[[ -z "$base" && -f .env ]] && base="$(sed -n 's/^MARKET_API_BASE_URL=//p' .env)"
[[ "$base" == https://* || "$1" == "--forget-token" ]] || { echo "Put MARKET_API_BASE_URL=https://... in a file called .env in this folder first."; exit 1; }
if [[ "$1" == "--forget-token" ]]; then security delete-generic-password -a genone-charts -s "$name" >/dev/null 2>&1; echo "The token is deleted from this Mac's Keychain."; exit; fi
echo "Paste the market data API token and press Return. Nothing appears while you paste, that is normal."
read -rs "token?Token: "; echo; token="${token//[[:space:]]/}"
if [[ ! "$token" =~ '^[A-Za-z0-9+/=_.-]{16,}$' ]]; then echo "That does not look like a token. Open this again and paste the whole token."; exit 1; fi
echo "Checking it. If the server was asleep this takes about a minute."
# Both commands read the token from standard input, so it never shows in the list of running programs
code="$(print -r -- "header = \"Authorization: Bearer $token\"" | curl -sS -m 120 -K - -o /dev/null -w '%{http_code}' "$base/v1/stocks/HDFCBANK")"
if [[ "$code" == 401 || "$code" == 403 ]]; then echo "The market data server does not accept this token. Nothing was saved."; exit 1; fi
print -r -- "add-generic-password -U -a genone-charts -s \"$name\" -w \"$token\"" | security -i >/dev/null || { echo "The token could not be saved."; exit 1; }
if [[ "$code" == 200 ]]; then echo "The token works and is saved. Refresh the chart to see the newest candles."; else echo "The token is saved, but the server did not answer properly just now ($code). Try the chart in a minute."; fi
