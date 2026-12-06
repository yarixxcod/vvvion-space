#!/usr/bin/env bash
set -Eeuo pipefail
[[ $EUID == 0 && $(hostname -s) == vvvion-amd-micro ]] || { echo 'Только root на веб-VPS vvvion-amd-micro.'; exit 1; }
cd /srv/vvvion
umask 077
exec 9>.vvvion-web-rollout.lock
flock -n 9 || { echo 'Другая выкладка уже работает.'; exit 1; }

repo=ghcr.io/yarixxcod/vvvion-vps-preview-20261205
cfg=compose-oracle.yml
container=vvvion-oracle-web-1
sha=${1:-}
digest=${2:-}
[[ "$sha" =~ ^[a-f0-9]{40}$ && "$digest" =~ ^sha256:[a-f0-9]{64}$ ]] || { echo 'Нужны точный коммит и digest из зелёного Docker CI.'; exit 1; }
new="$repo@$digest"
compose=(docker compose --env-file /dev/null -p vvvion-oracle)
running() { docker inspect -f '{{.Config.Image}}' "$container"; }
web_get() { curl --noproxy '*' -fsS --max-time 8 --resolve vvvion.space:443:127.0.0.1 "$@"; }
healthy() { web_get https://vvvion.space/api/health | python3 -c 'import json,sys; j=json.load(sys.stdin); sys.exit(not(j.get("ok") is True and j.get("db") is True))'; }
[[ -f "$cfg" && ! -L "$cfg" ]]
old=$(running)
if [[ "$old" == "$new" ]]; then healthy; echo VVVION_WAVE_LIVE; exit; fi
[[ "$old" == "$repo@sha256:"* && ${old##*:} =~ ^[a-f0-9]{64}$ && $("${compose[@]}" -f "$cfg" config --images web) == "$old" ]] ||
  { echo 'Работающий образ и Compose не совпадают либо образ не закреплён по digest. Ничего не изменено.'; exit 1; }
docker image inspect "$old" >/dev/null

stamp="$(date -u +%Y%m%dT%H%M%SZ).$$"
backup="$cfg.before-wave.$stamp"
cp -p -- "$cfg" "$backup"
stage=$(mktemp .compose-wave.XXXXXX)
work=$(mktemp -d)
backup_dir=/srv/vvvion/backups
mkdir -p -m 700 -- "$backup_dir"
dump="$backup_dir/wave-before-$stamp.dump"
changed=0
cleanup() {
  rc=$?
  trap - EXIT HUP INT TERM
  set +e
  if (( rc != 0 && changed )); then
    echo 'Новая версия не прошла проверку. Возвращаю старый веб; добавленные таблицы не удаляю.'
    back=$(mktemp .compose-rollback.XXXXXX)
    if cp -p -- "$backup" "$back" && mv -f -- "$back" "$cfg" &&
      "${compose[@]}" -f "$cfg" up -d --no-deps --no-build --pull never web; then
      for n in {1..20}; do
        if [[ $(running) == "$old" ]] && healthy 2>/dev/null; then echo VVVION_WAVE_ROLLED_BACK; break; fi
        if (( n == 20 )); then echo "Откат запущен, проверка не прошла. Конфиг: $backup"; fi
        sleep 2
      done
    else echo "Автооткат не завершён. Конфиг: $backup"; fi
  fi
  rm -f -- "$stage" "$dump.partial"
  rm -rf -- "$work"
  exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' HUP INT TERM

echo 'Качаю образ. Старый сайт продолжает работать…'
docker pull "$new"
[[ $(docker image inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$new") == "$sha" ]]
docker pull postgres:17-alpine
python3 - "$backup" "$stage" "$old" "$new" <<'PY'
import sys
from pathlib import Path
src, dst, old, new = sys.argv[1:]
raw = Path(src).read_bytes()
before = old.encode()
if raw.count(before) != 1:
    sys.exit('Не найдено ровно одно вхождение прежнего образа в Compose.')
Path(dst).write_bytes(raw.replace(before, new.encode(), 1))
PY
chmod --reference="$cfg" "$stage"
chown --reference="$cfg" "$stage"
[[ $("${compose[@]}" -f "$stage" config --images web) == "$new" ]]
cmp -s -- "$cfg" "$backup"
[[ $(running) == "$old" ]]

# Hashes are compared privately. The backup connects to exactly the DB the running
# web uses; if the migration URL is different, stop instead of guessing.
check_url='const {createHash}=require("node:crypto"); const base=process.env.DATABASE_URL?.trim(); const direct=process.env.DATABASE_URL_UNPOOLED?.trim(); if(!base || direct && direct!==base) process.exit(2); const u=new URL(base); if(!["postgres:","postgresql:"].includes(u.protocol)||/[\r\n]/.test(base)) process.exit(2); process.stdout.write(createHash("sha256").update(base).digest("hex"));'
if ! live_hash=$(docker exec "$container" node -e "$check_url") ||
   ! next_hash=$("${compose[@]}" -f "$stage" run --rm --no-deps -T --entrypoint node web -e "$check_url") ||
   [[ "$live_hash" != "$next_hash" ]]; then
  echo 'Не удалось подтвердить, что рабочий и новый контейнеры используют одну PostgreSQL. Остановлено.'
  exit 1
fi
echo 'Пишу резервную копию PostgreSQL…'
# PGDATABASE is a literal database name here, not a connection URI.
# Give libpq a private service file instead; the password never enters argv.
make_db_service() {
  docker exec -i "$container" node - <<'NODE'
try {
  const u = new URL(process.env.DATABASE_URL.trim());
  if (!["postgres:", "postgresql:"].includes(u.protocol) || u.hash) throw Error();
  const values = new Map([
    ["host", u.hostname.replace(/^\[|\]$/g, "")],
    ["port", u.port || "5432"],
    ["user", decodeURIComponent(u.username)],
    ["password", decodeURIComponent(u.password)],
    ["dbname", decodeURIComponent(u.pathname.slice(1))],
    ["connect_timeout", "15"],
  ]);
  if (["host","user","dbname"].some(key => !values.get(key))) throw Error();
  const allowed = new Set(["sslmode", "sslrootcert", "sslcert", "sslkey", "sslcrl",
    "sslcrldir", "channel_binding", "connect_timeout", "application_name",
    "options", "target_session_attrs", "gssencmode"]);
  const seen = new Set();
  for (const [key, value] of u.searchParams) {
    if (key === "uselibpqcompat") continue;
    if (!allowed.has(key) || seen.has(key)) throw Error();
    seen.add(key);
    values.set(key, value);
  }
  const noVerify = /^(1|true|yes)$/i.test((process.env.DATABASE_SSL_NO_VERIFY || "").trim());
  let ssl = values.get("sslmode") || "verify-full";
  if (ssl === "no-verify" || noVerify) ssl = "require";
  if (!["require","verify-ca","verify-full"].includes(ssl)) throw Error();
  values.set("sslmode", ssl);
  if (ssl.startsWith("verify-") && !values.has("sslrootcert")) values.set("sslrootcert", "/etc/ssl/certs/ca-certificates.crt");
  for (const value of values.values()) {
    if (value !== value.trim() || /[\x00-\x1f\x7f]/.test(value) || Buffer.byteLength(value) > 512) throw Error();
  }
  process.stdout.write("[vvvion]\n" + [...values].map(([k,v]) => k + "=" + v + "\n").join(""));
} catch {
  console.error("Не удалось безопасно подготовить настройки резервной копии PostgreSQL.");
  process.exitCode = 2;
}
NODE
}
make_db_service | docker run --rm --network "container:$container" -i postgres:17-alpine \
    sh -ec 'umask 077; PGSERVICEFILE=$(mktemp); export PGSERVICEFILE; cat > "$PGSERVICEFILE"; pg_dump --dbname=service=vvvion --format=custom --no-password' > "$dump.partial"
[[ -s "$dump.partial" ]]
docker run --rm -i --network none postgres:17-alpine pg_restore --file=/dev/null < "$dump.partial"
mv -- "$dump.partial" "$dump"
sha256sum "$dump" > "$dump.sha256"
echo "Копия проверена: $dump"

echo 'Применяю добавочные миграции до переключения веба…'
"${compose[@]}" -f "$stage" run --rm --no-deps -T --entrypoint node web scripts/migrate.mjs
cmp -s -- "$cfg" "$backup"
[[ $(running) == "$old" ]]
changed=1
mv -f -- "$stage" "$cfg"
"${compose[@]}" -f "$cfg" up -d --no-deps --no-build --pull never web
echo 'Проверяю HTTPS, PostgreSQL и стили…'
for n in {1..30}; do
  if [[ $(running) == "$new" ]] && healthy 2>/dev/null; then break; fi
  if (( n == 30 )); then echo 'Новая версия не прошла проверку здоровья.'; exit 1; fi
  sleep 2
done
web_get 'https://vvvion.space/?lang=ru' -o "$work/home.html"
css=$(python3 - "$work/home.html" <<'PY'
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin, urlsplit
import sys

class Style(HTMLParser):
    urls = []
    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == 'link' and 'stylesheet' in (a.get('rel') or '').lower().split() and a.get('href'):
            url = urlsplit(urljoin('https://vvvion.space/', a['href']))
            if url.netloc == 'vvvion.space' and url.scheme == 'https' and url.path.startswith('/assets/'):
                self.urls.append(url.geturl())

p = Style()
p.feed(Path(sys.argv[1]).read_text())
if not p.urls:
    sys.exit('Не найдены стили сайта.')
print(p.urls[0])
PY
)
mime=$(web_get "$css" -o "$work/main.css" -w '%{content_type}')
[[ "$mime" == text/css* && -s "$work/main.css" ]]
echo "Резервный Compose: /srv/vvvion/$backup"
echo VVVION_WAVE_LIVE
