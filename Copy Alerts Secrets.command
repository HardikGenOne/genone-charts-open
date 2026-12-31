#!/bin/zsh
# Double-click while Render asks for the secret values. It copies them one after another, so each only needs pasting. Nothing is shown or written to a file.
kept() { security find-generic-password -a genone-charts -s "$1" -w 2>/dev/null; }
own="GenOne Charts alerts engine token"
# The engine's own password is made once and kept in this Mac's Keychain
[[ -n "$(kept "$own")" ]] || print -r -- "add-generic-password -a genone-charts -s \"$own\" -w \"$(openssl rand -hex 32)\"" | security -i >/dev/null
trap 'printf "" | pbcopy' EXIT
for pair in "ALERTS_API_TOKEN=$own" "MARKET_API_TOKEN=GenOne Charts market API token" "TELEGRAM_BOT_TOKEN=GenOne Charts Telegram bot token"; do
  value="$(kept "${pair#*=}")"
  if [[ -z "$value" ]]; then echo "${pair%%=*} is not in this Mac's Keychain. Set it up first."; exit 1; fi
  printf '%s' "$value" | pbcopy
  read -rs "x?${pair%%=*} is copied. Paste it into that field on Render, then come back here and press Return."; echo
done
echo "All three are done. The clipboard is empty again."
