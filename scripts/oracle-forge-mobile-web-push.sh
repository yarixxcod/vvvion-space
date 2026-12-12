#!/usr/bin/env bash
# Build the exact tested Forge release, then update only the existing Oracle web service.
set -Eeuo pipefail
[[ $EUID == 0 && $(hostname -s) == vvvion-amd-micro && $(uname -m) == x86_64 && $# == 0 ]] ||
  { echo 'Запусти на VPS сайта от root, без аргументов.'; exit 1; }
umask 077
previous=5b4cdce5c217c4576917f25521107ed171db8174
expected_release=9ce26040d5fed84cddb19c97a0ec9054cee11d81
live_ref() {
  curl --noproxy '*' -fsS --max-time 15 --resolve vvvion.space:443:127.0.0.1 https://vvvion.space/api/health |
    python3 -c 'import json,sys; j=json.load(sys.stdin); assert j.get("ok") is True and j.get("db") is True; print(j.get("commit",""))'
}
current=$(live_ref)
if [[ "$current" == "$expected_release" ]]; then echo "VVVION_FORGE_LIVE=$current"; exit 0; fi
[[ "$current" == "$previous" ]] ||
  { echo 'На сайте уже другой коммит. Выкладка остановлена.'; exit 1; }
docker buildx version >/dev/null ||
  { echo 'Buildx не найден; ничего не изменено'; exit 1; }
exec 8>/run/lock/vvvion-local-build.lock
flock -n 8 || { echo 'Локальная сборка уже идёт'; exit 1; }

sha=$expected_release
tag="vvvion-local:sha-$sha"
builder="vvvion-local-$$"
root=$(docker info --format '{{.DockerRootDir}}')
for path in "$root" /tmp /var/lib/containerd; do
  [[ -d "$path" ]] || continue
  free=$(df -Pk -- "$path" | awk 'END{print $4}')
  (( free >= 8 * 1024 * 1024 )) ||
    { echo "Нужно 8 ГиБ свободного места на $path"; exit 1; }
done
awk '/^SwapFree:/ {ok=($2 >= 4194304)} END {exit !ok}' /proc/meminfo ||
  { echo 'Нужно минимум 4 ГиБ свободного swap'; exit 1; }

w=$(mktemp -d)
builder_created=0
cleanup() {
  if (( builder_created )); then docker buildx rm "$builder" >/dev/null 2>&1 || :; fi
  rm -rf -- "$w"
}
trap cleanup EXIT
printf '[worker.oci]\n  max-parallelism = 1\n' > "$w/buildkit.toml"
git init -q "$w/src"
branch=refs/heads/feat/forge-mobile-web-push
github=https://github.com/yarixxcod/vvvion-space.git
gitverse=https://gitverse.ru/morzspace/vvvion-space.git
gvgit() {
  GIT_TERMINAL_PROMPT=0 git -C "$w/src" -c credential.helper= \
    -c 'credential.helper=!/root/vvvion-gv.sh credential' \
    -c credential.useHttpPath=true -c http.followRedirects=false -c http.version=HTTP/1.1 "$@"
}
if ! test -x /root/vvvion-gv.sh; then
  echo 'Не найден сохранённый доступ GitVerse. Сайт не изменён.'
  exit 1
fi
remote=$(gvgit ls-remote "$gitverse" "$branch")
if [[ -z "$remote" ]]; then
  echo 'Публикую проверенный коммит в отдельную ветку GitVerse…'
  GIT_TERMINAL_PROMPT=0 git -C "$w/src" fetch -q --no-tags "$github" "$sha"
  test "$(git -C "$w/src" rev-parse FETCH_HEAD)" = "$sha"
  gvgit push --porcelain "$gitverse" "$sha:$branch"
fi
test "$(gvgit ls-remote --exit-code "$gitverse" "$branch" | cut -f1)" = "$sha" ||
  { echo 'Ветка GitVerse не совпадает с проверенным коммитом. Сайт не изменён.'; exit 1; }
echo "VVVION_GITVERSE_COMMIT=$sha"
gvgit fetch -q --no-tags "$gitverse" "$branch"
test "$(git -C "$w/src" rev-parse FETCH_HEAD)" = "$sha"
git -C "$w/src" checkout -q --detach FETCH_HEAD

if ! docker image inspect "$tag" >/dev/null 2>&1; then
  docker buildx create --name "$builder" --driver docker-container \
    --buildkitd-config "$w/buildkit.toml" \
    --driver-opt memory=512m,memory-swap=4g,cpu-period=100000,cpu-quota=50000 >/dev/null
  builder_created=1
  docker buildx build --builder "$builder" --platform linux/amd64 --load \
    --build-arg "VVVION_BUILD_SHA=$sha" --build-arg NODE_OPTIONS=--max-old-space-size=1536 \
    --label "org.opencontainers.image.revision=$sha" -t "$tag" "$w/src"
fi
test "$(docker image inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$tag")" = "$sha"
docker image inspect -f 'VVVION_LOCAL_IMAGE={{.Id}}' "$tag"
echo "VVVION_IMAGE_READY=$tag"

[[ $(live_ref) == "$previous" ]] || { echo "Прод поменялся во время сборки. Рабочий контейнер не трогаю."; exit 1; }
f="$w/local-rollout.sh"
image=$(docker image inspect -f '{{.Id}}' "$tag")
cp -- "$w/src/scripts/vps-wave-rollout.sh" "$f"
printf '%s  %s\n' '77d933bc3ef85a4f8407e9a68580cd6632053f56ce6707773382099b086a0330' "$f" | sha256sum -c -
python3 - "$f" <<'PY'
import sys
from pathlib import Path
p = Path(sys.argv[1])
s = p.read_text()
def replace(a, b):
    global s
    if s.count(a) != 1:
        raise SystemExit("Не совпал шаблон скрипта; выкладка не начата.")
    s = s.replace(a, b, 1)

a = s.index("digest=${2:-}\n")
b = s.index("compose=(", a)
s = s[:a] + '''[[ "$sha" =~ ^[a-f0-9]{40}$ ]]
new="vvvion-local:sha-$sha"
expected=${2:-}
[[ "$expected" =~ ^sha256:[a-f0-9]{64}$ ]]
[[ $(docker image inspect -f '{{.Id}} {{.Os}}/{{.Architecture}} {{index .Config.Labels "org.opencontainers.image.revision"}}' "$new") == "$expected linux/amd64 $sha" ]] ||
  { echo 'Образ или его идентификатор не совпал. Сайт не переключался.'; exit 1; }
''' + s[b:]
a = s.index('[[ "$old" == "$repo@sha256:"')
b = s.index('docker image inspect "$old"', a)
s = s[:a] + '''[[ "$old" =~ ^[a-zA-Z0-9./:_-]+@sha256:[a-f0-9]{64}$ || "$old" =~ ^vvvion-local:sha-[a-f0-9]{40}$ ]] &&
  [[ $("${compose[@]}" -f "$cfg" config --images web) == "$old" ]] ||
  { echo 'Текущий образ не закреплён или не совпадает с Compose. Остановлено.'; exit 1; }
'''.replace("\\$", "$") + s[b:]
replace('work=$(mktemp -d)\n', 'work=$(mktemp -d)\nprobe="vvvion-release-probe-$stamp"\n')
replace('  set +e\n', '  set +e\n  if [[ -n ${probe_id:-} ]]; then docker rm -f "$probe_id" >/dev/null 2>&1; fi\n')
a = s.index("echo 'Качаю образ.")
b = s.index("docker pull postgres:17-alpine", a)
s = s[:a] + '''echo 'Проверяю образ в отдельном контейнере без сети и боевой БД…'
probe_id=$(docker run -d --name "$probe" --network none \\
  -e PGLITE_DATA_DIR=memory -e YANDEX_METRICA_COUNTER_ID= \\
  --entrypoint sh "$new" -ec '
    test -s migrations/0093_google_oidc.sql
    test -s migrations/0094_google_metrica_legal.sql
    test -s migrations/0095_forge_model_access.sql
    test -s migrations/0096_forge_disk.sql
    test -s migrations/0097_ai_plan_limits.sql
    test -s migrations/0098_browser_push.sql
    d=/app/node_modules/@electric-sql/pglite/dist
    out=/app/.output/server/_libs
    mkdir -p "$out"
    for f in "$d"/*.wasm "$d"/*.data "$d"/*.tar.gz; do
      [ -f "$f" ] || continue
      [ -s "$out/${f##*/}" ] || cp -- "$f" "$out/"
    done
    test -s "$out/pglite.data"
    exec node .output/server/index.mjs
  ')
deadline=$((SECONDS+240))
until docker exec "$probe_id" node -e '
  fetch("http://127.0.0.1:8080/api/health", {signal:AbortSignal.timeout(15000)})
    .then(async r=>{const j=await r.json(); if(!r.ok||!j.ok||!j.db||j.commit!==process.argv[1])process.exit(1)})
    .catch(()=>process.exit(1))
' "$sha" 2>/dev/null; do
  if (( SECONDS >= deadline )) || [[ $(docker inspect -f '{{.State.Running}}' "$probe_id") != true ]]; then
    docker logs --tail 25 "$probe_id" >&2
    echo 'Временный образ проверку не прошёл. Рабочий сайт не переключался.'
    exit 1
  fi
  sleep 3
done
docker rm -f "$probe_id" >/dev/null
probe_id=""
echo 'Изолированная проверка пройдена.'
'''+s[b:]
replace("web_get 'https://vvvion.space/?lang=ru' -o", """web_get https://vvvion.space/api/health | python3 -c 'import json,sys; j=json.load(sys.stdin); sys.exit(j.get("commit") != sys.argv[1])' "$sha"
web_get 'https://vvvion.space/forge' -o "$work/forge.html"
grep -Fq '<title>VVVion Forge</title>' "$work/forge.html"
web_get 'https://vvvion.space/?lang=ru' -o""")
p.write_text(s)
PY
bash -n "$f"
(
  cd /srv/vvvion
  [[ -f .env && ! -L .env ]]
  exec 7>/run/lock/vvvion-webpush-env.lock
  flock -n 7
  state=$(python3 - <<'PUSH_STATE'
import re, sys
from pathlib import Path
data = Path(".env").read_bytes()
rows = re.findall(rb"(?m)^[ \t]*(?:export[ \t]+)?(WEB_PUSH_(?:PUBLIC_KEY|PRIVATE_KEY|CONTACT))[ \t]*=[^\r\n]*", data)
if not rows:
    print("new")
elif len(rows) == 3 and len(set(rows)) == 3:
    print("existing")
else:
    sys.exit("В .env неполная или повторяющаяся конфигурация Web Push; ключи не менял.")
PUSH_STATE
  )
  if [[ $state == new ]]; then
    docker run --rm --network none --entrypoint node "$tag" -e '
      const {privateKey}=require("node:crypto").generateKeyPairSync("ec",{namedCurve:"prime256v1"});
      const {x,y,d}=privateKey.export({format:"jwk"});
      const point=Buffer.concat([Buffer.from([4]),Buffer.from(x,"base64url"),Buffer.from(y,"base64url")]);
      console.log("WEB_PUSH_PUBLIC_KEY=" + point.toString("base64url"));
      console.log("WEB_PUSH_PRIVATE_KEY=" + d);
      console.log("WEB_PUSH_CONTACT=mailto:vvvion.space@mail.ru");
    ' > "$w/vapid"
    python3 - "$w/vapid" <<'PUSH_SAVE'
import os, re, sys, tempfile
from pathlib import Path
p = Path(".env")
st = p.stat()
data = p.read_bytes()
if re.search(rb"(?m)^[ \t]*(?:export[ \t]+)?WEB_PUSH_(?:PUBLIC_KEY|PRIVATE_KEY|CONTACT)[ \t]*=", data):
    sys.exit("Конфигурация изменилась, ключи не менял.")
keys = Path(sys.argv[1]).read_bytes()
if not re.fullmatch(rb"WEB_PUSH_PUBLIC_KEY=[A-Za-z0-9_-]{87}\nWEB_PUSH_PRIVATE_KEY=[A-Za-z0-9_-]{43}\nWEB_PUSH_CONTACT=mailto:vvvion\.space@mail\.ru\n", keys):
    sys.exit("Проверка формата VAPID не прошла.")
fd, name = tempfile.mkstemp(prefix=".env.browser-push.", dir=".")
try:
    with os.fdopen(fd, "wb") as f:
        os.fchown(f.fileno(), st.st_uid, st.st_gid)
        os.fchmod(f.fileno(), 0o600)
        f.write(data + (b"\n" if data and not data.endswith(b"\n") else b"") + keys)
        f.flush()
        os.fsync(f.fileno())
    os.replace(name, p)
finally:
    if os.path.exists(name): os.unlink(name)
PUSH_SAVE
  fi
  if ! docker compose --env-file /dev/null -p vvvion-oracle -f compose-oracle.yml config --format json |
    python3 -c 'import json,sys; e=json.load(sys.stdin)["services"]["web"].get("environment",{}); sys.stdout.write(json.dumps({k:e.get(k) for k in ("WEB_PUSH_PUBLIC_KEY","WEB_PUSH_PRIVATE_KEY","WEB_PUSH_CONTACT")}))' |
    docker run --rm --network none -i --entrypoint node "$tag" -e '
      try {
        const crypto=require("node:crypto"), env=JSON.parse(require("node:fs").readFileSync(0,"utf8"));
        const key=crypto.createECDH("prime256v1");
        const raw=env.WEB_PUSH_PRIVATE_KEY || "";
        if (!/^[A-Za-z0-9_-]{43}$/.test(raw)) process.exit(1);
        key.setPrivateKey(Buffer.from(raw,"base64url"));
        if (key.getPublicKey().toString("base64url")!==env.WEB_PUSH_PUBLIC_KEY ||
            !/^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/.test(env.WEB_PUSH_CONTACT || "")) process.exit(1);
      } catch { process.exit(1); }
    '; then
    echo 'Web Push не дошёл из .env до сервиса web или ключи неверны. Сайт не переключён.'
    exit 1
  fi
  echo 'VVVION_BROWSER_PUSH_CONFIG_READY'
)
bash "$f" "$sha" "$image"
[[ $(live_ref) == "$sha" ]]
echo "VVVION_FORGE_LIVE=$sha"
if curl -fsS --retry 1 --max-time 15 https://rus.vvvion.space/api/health |
    python3 -c 'import json,sys; d=json.load(sys.stdin); assert d.get("ok") is True and d.get("db") is True and d.get("commit")==sys.argv[1]' "$sha" &&
   curl -fsS --retry 1 --max-time 15 https://rus.vvvion.space/forge -o "$w/forge-mirror.html" &&
   grep -Fq '<title>VVVion Forge</title>' "$w/forge-mirror.html"; then
  echo 'VVVION_FORGE_MIRROR_OK'
else
  echo 'Основной сайт обновлён; зеркало пока не подтвердило новый Forge.'
fi
