#!/bin/zsh
# Double-click to open the website. It runs only on this Mac.
cd "${0:A:h}" || exit 1
if ! curl -sf -o /dev/null http://localhost:4600/data/v1/list.json; then
  bun="$HOME/.bun/bin/bun"; [[ -x "$bun" ]] || bun="$(command -v bun)"
  [[ -f dist/index.html ]] || "$bun" run build
  nohup "$bun" server/local.ts > website.log 2>&1 &!
  for i in {1..40}; do curl -sf -o /dev/null http://localhost:4600/data/v1/list.json && break; sleep 0.25; done
fi
open http://localhost:4600
echo "GenOne Charts is open at http://localhost:4600. You can close this window."
