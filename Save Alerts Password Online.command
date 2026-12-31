#!/bin/zsh
# Double-click to give the online website the password of the alerts engine. It goes from this Mac's Keychain straight to Cloudflare, and is not shown.
cd "${0:A:h}" || exit 1
password="$(security find-generic-password -a genone-charts -s "GenOne Charts alerts engine token" -w 2>/dev/null)"
if [[ -z "$password" ]]; then echo "The password is not in this Mac's Keychain. Run Copy Alerts Secrets.command first."; exit 1; fi
bun="$HOME/.bun/bin/bun"; [[ -x "$bun" ]] || bun="$(command -v bun)"
if printf '%s' "$password" | WRANGLER_SEND_METRICS=false "$bun" --bun node_modules/.bin/wrangler secret put ALERTS_API_TOKEN; then echo "Done. The Alerts page now works on the online website. You can close this window."; else echo "It was not saved. Try again."; fi
