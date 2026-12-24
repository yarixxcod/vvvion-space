#!/usr/bin/env bash
# Compression and HSTS in the host Caddy. Run after the release is live; a failed check puts the old file back.
set -euo pipefail
[[ $(id -u) == 0 && $(hostname -s) == vvvion-amd-micro ]] || { echo 'Нужен root на vvvion-amd-micro.' >&2; exit 1; }
dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
live=/etc/caddy/Caddyfile
[[ -s $live && ! -L $live ]] || { echo 'Нет обычного файла /etc/caddy/Caddyfile; Caddy не изменён.' >&2; exit 1; }
exec 9>/var/lock/vvvion-caddy-config.lock
flock -n 9 || { echo 'Другая настройка Caddy уже запущена.' >&2; exit 1; }
umask 077
work=$(mktemp -d)
applied=0
backup=
candidate=
cleanup() {
  local rc=$?
  trap - EXIT
  if (( rc != 0 && applied == 1 )); then
    if cp -a -- "$backup" "$live.restore" && mv -fT -- "$live.restore" "$live" && systemctl reload caddy; then
      echo 'CADDY_ROLLED_BACK'
    else
      echo "Критично: откат Caddy не завершён. Прежний файл: $backup" >&2
    fi
  fi
  [[ -z $candidate ]] || rm -f -- "$candidate"
  rm -rf -- "$work"
  exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT TERM HUP

site() { curl --noproxy '*' --resolve vvvion.space:443:127.0.0.1 -fsS --max-time 10 "$@"; }
healthy() { site https://vvvion.space/api/health | python3 -c 'import json,sys; j=json.load(sys.stdin); sys.exit(not (j.get("ok") is True and j.get("db") is True))'; }
healthy || { echo 'Сайт не отвечает как надо; Caddy не изменён.' >&2; exit 1; }

python3 -I "$dir/caddy-speed.py" "$live" "$work/Caddyfile"
if cmp -s -- "$live" "$work/Caddyfile"; then echo 'VVVION_CADDY_SPEED_OK (уже настроено)'; exit 0; fi
# The same folder keeps relative imports working during validation.
candidate=$(mktemp /etc/caddy/.Caddyfile.speed.XXXXXX)
cat "$work/Caddyfile" > "$candidate"
chown --reference="$live" "$candidate"
chmod --reference="$live" "$candidate"
caddy validate --config "$candidate" --adapter caddyfile > "$work/validate" 2>&1 ||
  { tail -n 5 "$work/validate" >&2; echo 'Caddy не принял новый файл; рабочий не изменён.' >&2; exit 1; }
backup=$(mktemp /etc/caddy/Caddyfile.before-speed.XXXXXX)
cp -a -- "$live" "$backup"
applied=1
mv -fT -- "$candidate" "$live"
systemctl reload caddy

ready=0
for ((i = 0; i < 10; i++)); do
  if healthy 2>/dev/null &&
     site -H 'Accept-Encoding: gzip' -H 'Accept: text/html' -D "$work/headers" -o "$work/page" 'https://vvvion.space/?lang=ru' 2>/dev/null &&
     grep -qi '^content-encoding: *gzip' "$work/headers" &&
     grep -qi '^strict-transport-security:' "$work/headers" &&
     gzip -t < "$work/page"; then ready=1; break; fi
  sleep 2
done
(( ready == 1 )) || { echo 'Сжатие или HSTS не подтвердились.' >&2; exit 1; }
applied=0
echo "Прежний Caddyfile: $backup"
echo 'VVVION_CADDY_SPEED_OK'
