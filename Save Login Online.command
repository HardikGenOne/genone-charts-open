#!/bin/zsh
# Double-click to give the online website the login you chose. What goes to Cloudflare is the scrambled check, never the password.
cd "${0:A:h}" || exit 1
login="$(security find-generic-password -a genone-charts -s "GenOne Charts owner login" -w 2>/dev/null)"
if [[ -z "$login" ]]; then echo "No login is set up yet. Run Set Up Owner Login.command first."; exit 1; fi
bun="$HOME/.bun/bin/bun"; [[ -x "$bun" ]] || bun="$(command -v bun)"
if printf '%s' "$login" | WRANGLER_SEND_METRICS=false "$bun" --bun node_modules/.bin/wrangler secret put OWNER_LOGIN; then echo "Done. The online website now uses this login, and everyone who was logged in with an older one is logged out."; else echo "It was not saved. Try again."; fi
