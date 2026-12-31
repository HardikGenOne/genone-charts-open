#!/bin/zsh
# Copies data/v1/ into the website/ folder of your private Cloudflare R2 bucket:  bun run upload
# Only ever writes under website/v1/.
# Needs "bunx wrangler login" once. Run it again after new data, or if it was interrupted.
me="${0:A}"; cd "${me:h}/../data" || exit 1
export bucket=your-bucket/website wrangler="${me:h}/../node_modules/.bin/wrangler" WRANGLER_SEND_METRICS=false WRANGLER_HIDE_BANNER=true
put() {
  [[ "$1" == v1/* && "$1" != *..* ]] || { echo "Not a website file: $1"; return 1; }
  local type=application/octet-stream; [[ "$1" == *.json ]] && type=application/json
  for try in 1 2 3; do bun --bun "$wrangler" r2 object put "$bucket/$1" --file "$1" --content-type "$type" --remote </dev/null >/dev/null 2>&1 && return; sleep $((try * 3)); done
  echo "Not uploaded: $1"; return 1
}
if [[ "$1" == --one ]]; then put "$2"; exit; fi
# The stock list goes last: it holds the data's version, so the page never asks for candles that are not there yet
find v1 -type f \( -name '*.bin' -o -name '*.json' \) ! -path v1/list.json ! -path 'v1/financials/*' -print0 | xargs -0 -n1 -P8 "$me" --one && "$me" --one v1/list.json && echo "Everything is uploaded." || { echo "Some files are missing. Run this again."; exit 1; }
