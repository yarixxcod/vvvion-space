#!/usr/bin/env bash
# Run on the Oracle VVVion host after publishing approved legal documents.
set -euo pipefail
umask 077
[[ ${1:-} == --apply && $# -eq 1 ]] || { echo 'Usage: bash scripts/oracle-enable-metrica.sh --apply' >&2; exit 2; }
[[ $(id -u) == 0 ]] || { echo 'Run as root on vvvion-amd-micro' >&2; exit 2; }
cd /srv/vvvion
[[ -f .env && ! -L .env && -f compose-oracle.yml ]]
command -v flock >/dev/null
exec 9>/run/lock/vvvion-metrica.lock
flock -n 9
counter=115002719
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
for domain in vvvion.space rus.vvvion.space; do
  code=$(curl -fsS --proto '=https' --max-time 25 -o "$work/legal-$domain" -w '%{http_code}' "https://$domain/legal")
  [[ $code == 200 ]] || { echo "Не получена публикация /legal на $domain" >&2; exit 1; }
done
python3 - "$work" <<'PY'
from pathlib import Path
from sys import argv
from html.parser import HTMLParser
class Docs(HTMLParser):
    def __init__(self):
        super().__init__()
        self.ids = set()
        self.headings = []
        self.in_heading = False
    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == 'div' and attrs.get('id') in {'privacy', 'terms'}:
            self.ids.add(attrs['id'])
        if tag == 'h3':
            self.in_heading = True
    def handle_endtag(self, tag):
        if tag == 'h3':
            self.in_heading = False
    def handle_data(self, data):
        if self.in_heading:
            self.headings.append(data.strip().lower())
for report in Path(argv[1]).glob('legal-*'):
    d = Docs()
    d.feed(report.read_text(encoding='utf-8'))
    if d.ids != {'privacy', 'terms'} or not any('google' in s for s in d.headings) or not any('метрик' in s for s in d.headings):
        raise SystemExit('QA: нужны обе опубликованные страницы с разделами про Google и Метрику: ' + report.name)
PY
compose=(docker compose --env-file /dev/null -p vvvion-oracle -f compose-oracle.yml)
before=$("${compose[@]}" ps -q web)
[[ -n $before ]]
before_image=$(docker inspect -f '{{.Image}}' "$before")
configured_image=$("${compose[@]}" config --images web)
[[ -n $configured_image && $(docker image inspect -f '{{.Id}}' "$configured_image") == "$before_image" ]] || {
  echo 'Compose указывает не на текущий образ; сначала завершите релиз.' >&2; exit 1;
}
if docker exec "$before" node -e 'process.exit(process.env.YANDEX_METRICA_COUNTER_ID === process.argv[1] ? 0 : 1)' "$counter"; then
  echo 'VVVION_METRICA_ALREADY_ON'
  exit 0
fi
backup=$(mktemp -p /srv/vvvion .env.before-metrica.XXXXXXXX)
cp --preserve=mode,ownership -- .env "$backup"
chmod 600 "$backup"
python3 - "$counter" <<'PY'
import os, re, sys, tempfile
from pathlib import Path
p = Path('.env')
st = p.stat()
original = p.read_bytes()
match = re.compile(rb'(?m)^[ \t]*(?:export[ \t]+)?YANDEX_METRICA_COUNTER_ID[ \t]*=[^\r\n]*')
rows = list(match.finditer(original))
if len(rows) > 1:
    raise SystemExit('Повторяется YANDEX_METRICA_COUNTER_ID; .env не изменён.')
if rows and rows[0].group().split(b'=', 1)[1].strip() not in (b'', b'""', b"''", sys.argv[1].encode()):
    raise SystemExit('Уже указан другой счётчик; .env не изменён.')
value = b'YANDEX_METRICA_COUNTER_ID=' + sys.argv[1].encode()
new = match.sub(lambda _:value,original) if rows else (original + (b'\n' if original and not original.endswith(b'\n') else b'') + value + b'\n')
fd, name = tempfile.mkstemp(prefix='.env.metrica.', dir='.')
try:
    with os.fdopen(fd, 'wb') as f:
        os.fchown(f.fileno(), st.st_uid, st.st_gid)
        os.fchmod(f.fileno(), 0o600)
        f.write(new)
        f.flush()
        os.fsync(f.fileno())
    os.replace(name, p)
finally:
    if os.path.exists(name): os.unlink(name)
PY
restart() { "${compose[@]}" up -d --no-deps --no-build --pull never --force-recreate web; }
check() {
  local current
  current=$("${compose[@]}" ps -q web) || return 1
  [[ -n $current && $(docker inspect -f '{{.Image}}' "$current") == "$before_image" ]] || return 1
  docker exec "$current" node -e 'process.exit(process.env.YANDEX_METRICA_COUNTER_ID === process.argv[1] ? 0 : 1)' "$counter" || return 1
  curl -fsS --max-time 10 https://vvvion.space/api/health >"$work/health" || return 1
  python3 -c 'import json,sys; h=json.load(open(sys.argv[1])); sys.exit(0 if h.get("ok") is True and h.get("db") is True else 1)' "$work/health"
}
if restart; then
  for _ in {1..20}; do
    if check; then echo 'VVVION_METRICA_ON: теперь проверьте согласие и реальный визит'; exit 0; fi
    sleep 2
  done
fi
restore=$(mktemp -p /srv/vvvion .env.restore-metrica.XXXXXXXX)
cp --preserve=mode,ownership -- "$backup" "$restore"
mv -T -- "$restore" .env
if restart; then
  echo 'Метрика не прошла проверку; прежняя конфигурация web восстановлена.' >&2
else
  echo 'Файл .env восстановлен, но web не перезапустился. Проверьте docker compose ps web.' >&2
fi
exit 1
