#!/usr/bin/env bash
# Run only after the mobile host patch is live on the web VPS.
set -euo pipefail
[[ $(id -u) == 0 && $(hostname -s) == vvvion-amd-micro ]] || { echo 'Нужен root на vvvion-amd-micro.' >&2; exit 1; }
[[ $# == 1 && $1 =~ ^[a-f0-9]{40}$ ]] || { echo 'Укажи точный SHA уже выложенного релиза.' >&2; exit 1; }
release=$1
dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
fragment=$dir/../deploy/caddy/mobile-backend.Caddyfile
live=/etc/caddy/Caddyfile
[[ -s $fragment && -s $live ]] || { echo 'Нет файла правила или рабочего Caddyfile.' >&2; exit 1; }
exec 9>/var/lock/vvvion-caddy-config.lock
flock -n 9 || { echo 'Другая настройка Caddy уже запущена.' >&2; exit 1; }
umask 077
work=$(mktemp -d /etc/caddy/.vvvion-backend.XXXXXX)
applied=0
backup=
candidate=
cleanup() {
  local rc=$?
  trap - EXIT
  if (( rc != 0 && applied == 1 )); then
    if cp -a -- "$backup" "$work/restore" &&
       mv -fT -- "$work/restore" "$live" && systemctl reload caddy; then
      echo 'CADDY_ROLLED_BACK'
    else
      echo "Критично: автоматический откат не завершён. Резервная копия: $backup" >&2
    fi
  fi
  [[ -z $candidate ]] || rm -f -- "$candidate"
  rm -rf -- "$work"
  exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

check_live() {
  curl --noproxy '*' --resolve vvvion.space:443:127.0.0.1 -fsS --max-time 8     https://vvvion.space/api/health |
    python3 -c 'import json,sys; a=json.load(sys.stdin); assert a.get("ok") is True and a.get("db") is True and a.get("commit")==sys.argv[1]' "$release"
}
check_live || { echo 'В проде не тот SHA или БД не готова. Caddy не изменён.' >&2; exit 1; }

main_ip=$(getent ahostsv4 vvvion.space | awk '{print $1}' | sort -u)
backend_ip=$(getent ahostsv4 backend.vvvion.space | awk '{print $1}' | sort -u)
[[ $main_ip == 134.98.137.153 && $backend_ip == "$main_ip" ]] ||
  { echo 'DNS обоих имён должен вести на один Oracle IPv4. Caddy не изменён.' >&2; exit 1; }

python3 - "$live" "$fragment" "$work/Caddyfile" <<'PY'
import re, sys
from pathlib import Path
config, block, output = map(Path, sys.argv[1:])
text = config.read_text()
start, end = "# BEGIN VVVION MOBILE BACKEND", "# END VVVION MOBILE BACKEND"
start_hsts, end_hsts = "# BEGIN VVVION MAIN HSTS", "# END VVVION MAIN HSTS"
for a, b in ((start, end), (start_hsts, end_hsts)):
    if text.count(a) != text.count(b) or text.count(a) > 1:
        raise SystemExit("Некорректные границы управляемого блока.")
    text = re.sub(r"(?ms)^([ \t]*)" + re.escape(a) + r"\n.*?^[ \t]*" + re.escape(b) + r"\n?", "", text)
if re.search(r"(?mi)^[^#\n]*\bbackend\.vvvion\.space\b", text):
    raise SystemExit("У backend уже есть ручная конфигурация; не перезаписываю.")
main = list(re.finditer(r"(?m)^vvvion\.space[ \t]*\{[ \t]*\n", text))
if len(main) != 1:
    raise SystemExit("Не нашёл отдельный блок vvvion.space; Caddyfile не изменён.")
start_idx = main[0].end()
# Do not append a conflicting HSTS directive if an operator already set one.
i = re.search(r"(?m)^\}", text[start_idx:])
if not i:
    raise SystemExit("Не нашёл конец блока vvvion.space.")
if "strict-transport-security" not in text[start_idx:start_idx+i.start()].lower():
    hsts = f'\t{start_hsts}\n\theader Strict-Transport-Security "max-age=300"\n\t{end_hsts}\n'
    text = text[:start_idx] + hsts + text[start_idx:]
output.write_text(text.rstrip()+"\n\n"+start+"\n"+block.read_text().rstrip()+"\n"+end+"\n")
PY

# Preserve include resolution by validating with the same absolute directory.
candidate=$(mktemp /etc/caddy/.Caddyfile.mobile.XXXXXX)
cat "$work/Caddyfile" >"$candidate"
chown --reference="$live" "$candidate"
chmod --reference="$live" "$candidate"
caddy validate --config "$candidate" --adapter caddyfile
backup=$(mktemp /etc/caddy/Caddyfile.before-mobile.XXXXXX)
cp -a -- "$live" "$backup"
applied=1
mv -fT -- "$candidate" "$live"
systemctl reload caddy

transport=(--noproxy '*' --resolve backend.vvvion.space:443:127.0.0.1 -sS --max-time 6)
ready=0
for ((i=0;i<20;i++)); do
  if curl "${transport[@]}" -fs -D "$work/headers" -o "$work/body" \
       https://backend.vvvion.space/api/mobile/v1/config 2>/dev/null &&
     grep -qiE '^x-vvvion-mobile-host:[[:space:]]*backend\.vvvion\.space[[:space:]]*$' "$work/headers" &&
     grep -qi '^strict-transport-security:' "$work/headers"; then
    ready=1; break
  fi
  sleep 3
done
(( ready == 1 )) || { echo 'HTTPS или новая серверная защита не подтвердились.' >&2; exit 1; }
[[ $(curl "${transport[@]}" -o /dev/null -w '%{http_code}' https://backend.vvvion.space/api/mobile/v1/me) == 401 ]]
[[ $(curl "${transport[@]}" -o /dev/null -w '%{http_code}' https://backend.vvvion.space/api/health) == 404 ]]
[[ $(curl "${transport[@]}" -o /dev/null -w '%{http_code}' https://backend.vvvion.space/api/auth/get-session) == 404 ]]
check_live
curl --noproxy '*' --resolve vvvion.space:443:127.0.0.1 -fsS --max-time 8 -D "$work/main-headers" -o /dev/null https://vvvion.space/api/health
grep -qi '^strict-transport-security:' "$work/main-headers"
applied=0
printf 'VVVION_MOBILE_BACKEND_LIVE\nРезервный Caddyfile: %s\n' "$backup"
