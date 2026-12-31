#!/bin/zsh
# Double-click to choose or change the owner's login ID and password. Only a scrambled check of them is kept, in this Mac's Keychain. Nobody can read the password back from it.
cd "${0:A:h}" || exit 1
name="GenOne Charts owner login"
if [[ "$1" == "--forget-login" ]]; then security delete-generic-password -a genone-charts -s "$name" >/dev/null 2>&1; echo "The login is deleted from this Mac's Keychain."; exit; fi
bun="$HOME/.bun/bin/bun"; [[ -x "$bun" ]] || bun="$(command -v bun)"
echo "Choose the login for the owner of GenOne Charts. Use a password you use nowhere else, with at least 12 characters."
read -r "id?Login ID: "; id="${id## }"; id="${id%% }"
if [[ -z "$id" ]]; then echo "The ID is empty. Open this again."; exit 1; fi
echo "Nothing appears while you type the password, that is normal."
read -rs "password?Password: "; echo
if (( ${#password} < 12 )); then echo "That is shorter than 12 characters. Nothing was saved. Open this again."; exit 1; fi
if [[ "${password:l}" == *"${id:l}"* ]]; then echo "The password must not contain the ID. Nothing was saved. Open this again."; exit 1; fi
read -rs "again?The same password again: "; echo
if [[ "$password" != "$again" ]]; then echo "The two are not the same. Nothing was saved. Open this again."; exit 1; fi
kept="$(printf '%s\n%s' "$id" "$password" | "$bun" scripts/make_login.ts)"
[[ "$kept" == v1.* ]] || { echo "It did not work. Try again."; exit 1; }
print -r -- "add-generic-password -U -a genone-charts -s \"$name\" -w \"$kept\"" | security -i >/dev/null || { echo "The login could not be saved."; exit 1; }
echo "Saved on this Mac. To try it, double-click Try Guest Mode.command. A login that was saved online before stays the same until you run Save Login Online.command."
