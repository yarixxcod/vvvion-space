#!/usr/bin/env bash
# The part of oracle-music.sh that turns top-ups on, against a made-up settings file and a made-up docker.
set -Eeuo pipefail
here=$(cd "$(dirname "$0")" && pwd)
bash -n "$here/oracle-music.sh"
t=$(mktemp -d); trap 'rm -rf "$t"' EXIT
sed -n '/^# --- pay begin/,/^# --- pay end/p' "$here/oracle-music.sh" > "$t/pay.sh"
env_file="$t/.env"
docker() { # config --format json of a service that reads .env
  python3 - "$env_file" <<'PY'
import json, sys
rows = dict(l.split("=", 1) for l in open(sys.argv[1]).read().splitlines() if "=" in l)
print(json.dumps({"services": {"web": {"environment": rows}}}))
PY
}
printf 'KEEP=one\nPAY_TOPUP=false\nCRYPTOPAY_TOKEN=\nLAST=two' > "$env_file"; chmod 640 "$env_file"
source "$t/pay.sh" </dev/null
[[ $pay_on == 0 ]]; if pay_seen; then exit 1; fi
pay_token=123:$(printf 'a%.0s' {1..35})
[[ $(pay_save) == changed ]]; pay_seen
grep -qx KEEP=one "$env_file"; grep -qx LAST=two "$env_file"; grep -qx CRYPTOPAY_NETWORK=mainnet "$env_file"
[[ $(grep -c '^PAY_TOPUP=' "$env_file") == 1 && $(grep -c '^CRYPTOPAY_TOKEN=' "$env_file") == 1 && $(stat -c %a "$env_file") == 600 ]]
cp "$env_file" "$t/first"; pay_token=""
[[ $(pay_save) == same ]]; cmp "$env_file" "$t/first"
PAY_API=file:///nowhere source "$t/pay.sh" </dev/null; [[ $pay_on == 1 ]] # nobody answers: the key stays
mkdir "$t/yes" "$t/no"; echo '{"ok":true,"result":{}}' > "$t/yes/getMe"; echo '{"ok":false}' > "$t/no/getMe"
PAY_API="file://$t/yes" pay_ok 1:a; if PAY_API="file://$t/no" pay_ok 1:a; then exit 1; fi
good=77:$(printf 'b%.0s' {1..35})
for row in "CRYPTO_BOT_API_TOKEN=\"$good\"" "export CryptoPay_Key='$good'" "CRYPTOPAY_TOKEN=  $good  "; do
  printf 'KEEP=one\nTELEGRAM_BOT_TOKEN=12345:%s\nCRYPTOPAY_NETWORK=testnet\n%s\n' "$(printf 'z%.0s' {1..35})" "$row" > "$env_file"
  PAY_API="file://$t/yes"; source "$t/pay.sh" </dev/null; [[ $pay_on == 1 && $pay_token == "$good" ]]
  [[ $(pay_save) == changed ]]; pay_seen; grep -qx "CRYPTOPAY_TOKEN=$good" "$env_file"; grep -qx CRYPTOPAY_NETWORK=mainnet "$env_file"; grep -q ^TELEGRAM_BOT_TOKEN= "$env_file"
done
PAY_API="file://$t/no" PAY_TEST_API="file://$t/yes"; source "$t/pay.sh" </dev/null > "$t/said"; [[ $pay_on == 0 && -z $pay_token ]]; grep -q 'тестовой сети' "$t/said"; if grep -q "$good" "$t/said"; then exit 1; fi
printf 'TELEGRAM_BOT_TOKEN=%s\n' "$good" > "$env_file"; source "$t/pay.sh" </dev/null; [[ $pay_on == 0 ]]
[[ -z $(ls -A "$t" | grep '^\.env\.pay' || true) ]]
echo 'pay part: ok'
