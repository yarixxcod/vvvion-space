#!/usr/bin/env bash
# Opens the address of CryptoBot in the host Caddy: the site answers it, but the web server in front of it said 404.
# Adds one managed block to vvvion.space and nothing else; a failed check puts the old file back.
set -Eeuo pipefail
[[ $EUID == 0 && $(hostname -s) == vvvion-amd-micro && $# == 0 ]] || { echo 'Запусти на VPS сайта от root, без аргументов.'; exit 1; }
umask 077
env_file=/srv/vvvion/.env
live=/etc/caddy/Caddyfile
[[ -s $live && ! -L $live ]] || { echo 'Нет обычного файла /etc/caddy/Caddyfile; ничего не изменено.'; exit 1; }
exec 9>/var/lock/vvvion-caddy-config.lock
flock -n 9 || { echo 'Другая настройка Caddy уже идёт.'; exit 1; }
work=$(mktemp -d); applied=0; backup=""; candidate=""
cleanup() {
  local rc=$?
  trap - EXIT
  if (( rc != 0 && applied )); then
    if cp -a -- "$backup" "$live.restore" && mv -fT -- "$live.restore" "$live" && systemctl reload caddy; then echo 'Прежние настройки Caddy возвращены, сайт работает как раньше.'
    else echo "Критично: откат Caddy не завершён. Прежний файл: $backup"; fi
  fi
  [[ -z $candidate ]] || rm -f -- "$candidate"
  rm -rf -- "$work"
  exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT TERM HUP

hook=$(sed -nE "s/^[[:space:]]*(export[[:space:]]+)?CRYPTOPAY_WEBHOOK_SECRET[[:space:]]*=[[:space:]]*([A-Za-z0-9_-]+)[[:space:]]*$/\2/p" "$env_file" | tail -n 1)
[[ -n $hook ]] || { echo 'В .env нет кода вебхука. Сначала запусти обновление сайта.'; exit 1; }
# Without a signature the site that knows the address says 401, anything in front of it says 404. The address never enters argv.
knock() { local base=$1; shift; printf 'url = "%s/api/webhooks/cryptopay/%s"\n' "$base" "$hook" | curl --noproxy '*' -sS --max-time 20 "$@" -X POST -d '{}' -o /dev/null -w '%{http_code}' -K - 2>/dev/null || true; }
near() { knock https://vvvion.space --resolve vvvion.space:443:127.0.0.1; }
healthy() { curl --noproxy '*' --resolve vvvion.space:443:127.0.0.1 -fsS --max-time 10 https://vvvion.space/api/health | python3 -c 'import json,sys; j=json.load(sys.stdin); sys.exit(not (j.get("ok") is True and j.get("db") is True))'; }
healthy || { echo 'Сайт не отвечает как надо; Caddy не изменён.'; exit 1; }

if [[ $(near) == 401 ]]; then echo 'Адрес уже открыт.'
else
  app=$(knock http://127.0.0.1:18080 -H 'Host: vvvion.space' -H 'X-Forwarded-Host: vvvion.space' -H 'X-Forwarded-Proto: https')
  [[ $app == 401 ]] || { echo "Сам сайт ответил $app, Caddy ни при чём и не изменён. Пришли эту строку."; exit 1; }
  python3 -I - "$live" "$work/Caddyfile" <<'STAGE'
import re, sys
from pathlib import Path
text = Path(sys.argv[1]).read_text()
begin, end = "# BEGIN VVVION CRYPTOPAY", "# END VVVION CRYPTOPAY"
if text.count(begin) != text.count(end): sys.exit("Некорректные границы управляемого блока; Caddy не изменён.")
text = re.sub(r"(?ms)^[ \t]*" + begin + r"\n.*?^[ \t]*" + end + r"\n?", "", text)
name = re.compile(r"(?:https://)?vvvion\.space(?::443)?")
found = [m for m in re.finditer(r"(?m)^([^\s#({][^{}\n]*?)[ \t]*\{[ \t]*\n", text) if any(name.fullmatch(part) for part in re.split(r"[,\s]+", m[1]))]
if len(found) != 1: sys.exit("Не нашёл отдельный блок vvvion.space; Caddy не изменён.")
block = f"""\t{begin}
\thandle /api/webhooks/cryptopay/* {{
\t\treverse_proxy 127.0.0.1:18080 {{
\t\t\theader_up X-Vvvion-Client-IP {{remote_host}}
\t\t\theader_up -X-Vvvion-Mirror-*
\t\t}}
\t}}
\t{end}
"""
at = found[0].end()
Path(sys.argv[2]).write_text(text[:at] + block + text[at:])
STAGE
  # The same folder keeps relative imports working during validation.
  candidate=$(mktemp /etc/caddy/.Caddyfile.webhook.XXXXXX)
  cat "$work/Caddyfile" > "$candidate"
  chown --reference="$live" "$candidate"; chmod --reference="$live" "$candidate"
  caddy validate --config "$candidate" --adapter caddyfile > "$work/validate" 2>&1 || { tail -n 5 "$work/validate"; echo 'Caddy не принял новый файл; рабочий не изменён.'; exit 1; }
  backup=$(mktemp /etc/caddy/Caddyfile.before-webhook.XXXXXX)
  cp -a -- "$live" "$backup"
  applied=1
  mv -fT -- "$candidate" "$live"; candidate=""
  systemctl reload caddy
  ok=0
  for n in {1..10}; do
    sleep 2
    if [[ $(near) == 401 ]] && healthy; then ok=1; break; fi
  done
  if (( ! ok )); then
    echo "Адрес всё ещё отвечает $(near). Правила Caddy с ответом 404, пришли эти строки:"
    grep -nE 'respond|error|handle|route|import|webhook|@' "$live" | head -n 60
    exit 1
  fi
  applied=0
  echo "Резервный Caddyfile: $backup"
fi
far=$(knock https://vvvion.space)
if [[ $far == 401 ]]; then echo 'VVVION_WEBHOOK_READY'; else echo "С сервера адрес открыт, снаружи отвечает $far. Пришли эту строку."; fi
