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
# The compose file with its own values: they go, everything else stays. With the real docker, which needs no server for this.
unset -f docker
if command docker compose version >/dev/null 2>&1; then
  printf 'KEEP=one\nCRYPTOPAY_TOKEN=%s\nCRYPTOPAY_NETWORK=mainnet\nCRYPTOPAY_WEBHOOK_SECRET=%s\nCRYPTOPAY_ENABLED=true\nPAY_TOPUP=true\n' "$good" "$(printf 'c%.0s' {1..48})" > "$env_file"
  yml="$t/compose-oracle.yml"
  for own in '      CRYPTOPAY_ENABLED: "false"\n      PAY_TOPUP: ${PAY_TOPUP:-false}\n      CRYPTOPAY_TOKEN: ${CRYPTOPAY_TOKEN:-}\n      PORT: "8080"\n' '      - CRYPTOPAY_ENABLED=false\n      - PORT=8080\n      - PAY_TOPUP\n' '      PAY_TOPUP: "false" # off\n' '      CRYPTOPAY_WEBHOOK_SECRET: another-secret-of-a-good-length\n      CRYPTOPAY_TOKEN: "1:x"\n      CRYPTOPAY_ENABLED: "true"\n      PAY_TOPUP: "true"\n'; do
    printf 'services:\n  db:\n    image: d\n    environment:\n      A: b\n  web:\n    image: x\n    env_file: .env\n    environment:\n'"$own"'\n  side:\n    image: y\n' > "$yml"
    cp "$yml" "$t/again"; pay_unpin >/dev/null; if cmp -s "$yml" "$t/again"; then exit 1; fi; pay_seen; grep -q 'image: y' "$yml"; if grep -q PAY_TOPUP "$yml"; then exit 1; fi
    cp "$yml" "$t/again"; pay_unpin; cmp "$yml" "$t/again"
  done
  printf 'services:\n  web:\n    image: x\n    env_file: [.env, .env.old]\n' > "$yml"; echo PAY_TOPUP=false > "$t/.env.old"; cp "$yml" "$t/again"
  if pay_unpin > "$t/said"; then exit 1; fi; cat "$t/said"; cmp "$yml" "$t/again"; if grep -q "$good" "$t/said"; then exit 1; fi
fi
[[ $(pay_row CRYPTOPAY_TOKEN) == "$good" ]]
echo "pay part: ok"
