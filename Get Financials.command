#!/bin/zsh
# Double-click to download or update every company's financials. The first time it asks for your Upstox Analytics Token.
cd "${0:A:h}" || exit 1
python3 scripts/get_financials.py "$@"
echo; echo "You can close this window."
