#!/bin/zsh
# Double-click to see the website as everyone else will see it online, with the guest mode and the owner login. It runs only on this Mac, beside the normal one.
cd "${0:A:h}" || exit 1
bun="$HOME/.bun/bin/bun"; [[ -x "$bun" ]] || bun="$(command -v bun)"
if ! curl -sf -o /dev/null http://localhost:4610/api/session; then
  [[ -f dist/index.html ]] || "$bun" run build
  LOGIN=on PORT=4610 "$bun" server/local.ts &
  trap "kill $! 2>/dev/null" EXIT
  for i in {1..40}; do curl -sf -o /dev/null http://localhost:4610/api/session && break; sleep 0.25; done
fi
open http://localhost:4610
echo "The guest mode is open at http://localhost:4610. Log in there with the ID and password from Set Up Owner Login.command."
echo "Close this window when you are done."
wait
