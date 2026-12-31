#!/bin/zsh
# Double-click to save or replace the token of your Telegram bot. It goes into this Mac's Keychain, never into a file.
cd "${0:A:h}" || exit 1
name="GenOne Charts Telegram bot token"
if [[ "$1" == "--forget-token" ]]; then security delete-generic-password -a genone-charts -s "$name" >/dev/null 2>&1; echo "The bot token is deleted from this Mac's Keychain."; exit; fi
echo "First make a bot: open Telegram, search for @BotFather (the one with the blue tick), send /newbot and follow it. It gives you a token."
echo "Paste that token and press Return. Nothing appears while you paste, that is normal."
read -rs "token?Token: "; echo; token="${token//[[:space:]]/}"
if [[ ! "$token" =~ '^[0-9]{6,}:[A-Za-z0-9_-]{30,}$' ]]; then echo "That does not look like a bot token. Open this again and paste the whole token."; exit 1; fi
# Both commands read the token from standard input, so it never shows in the list of running programs
code="$(print -r -- "url = \"https://api.telegram.org/bot$token/getMe\"" | curl -sS -m 30 -K - -o /dev/null -w '%{http_code}')"
if [[ "$code" == 401 || "$code" == 404 ]]; then echo "Telegram does not accept this token. Nothing was saved."; exit 1; fi
print -r -- "add-generic-password -U -a genone-charts -s \"$name\" -w \"$token\"" | security -i >/dev/null || { echo "The token could not be saved."; exit 1; }
if [[ "$code" == 200 ]]; then echo "The bot works and is saved."; else echo "The token is saved, but Telegram did not answer just now ($code)."; fi
echo "Within a minute, the Alerts page of the website shows Connect Telegram."
