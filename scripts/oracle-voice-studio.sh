#!/usr/bin/env bash
# Build the pinned voice studio release and update only the existing Oracle web service.
set -Eeuo pipefail
[[ $EUID == 0 && $(hostname -s) == vvvion-amd-micro && $(uname -m) == x86_64 && $# == 2 && ${1:-} =~ ^[a-f0-9]{40}$ && -f "${2:-}" ]] ||
  { echo 'Запусти на VPS сайта от root с полным Git SHA и закрытым пакетом обновления.'; exit 1; }
umask 077
base=94398efe5b937ca0b9ac6825035295b6a6702d44
chat=d23ad033b3a46a984de92f7b5cbfd3fc2bb0b5d1
voice_studio=0baee8e3af44bbd4c478fd2585988387f489e926
expected_release=$1
bundle=$(realpath -- "$2")
live_ref() {
  curl --noproxy '*' -fsS --max-time 15 --resolve vvvion.space:443:127.0.0.1 https://vvvion.space/api/health |
    python3 -c 'import json,sys; j=json.load(sys.stdin); assert j.get("ok") is True and j.get("db") is True; print(j.get("commit",""))'
}
current=$(live_ref)
if [[ "$current" == "$expected_release" ]]; then echo "VVVION_WEB_LIVE=$current"; exit 0; fi
[[ "$current" == "$base" || "$current" == "$chat" || "$current" == "$voice_studio" ]] ||
  { echo 'На сайте уже другой коммит. Выкладка остановлена.'; exit 1; }
previous=$current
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
github=https://github.com/yarixxcod/vvvion-space.git
echo 'Проверяю исходную версию и пакет обновления…'
GIT_TERMINAL_PROMPT=0 git -C "$w/src" -c credential.helper= -c http.followRedirects=false fetch -q --depth=1 --no-tags "$github" "$base"
test "$(git -C "$w/src" rev-parse FETCH_HEAD)" = "$base"
git -C "$w/src" bundle verify "$bundle"
git -C "$w/src" fetch -q --no-tags "$bundle" refs/heads/feat/voice-studio
test "$(git -C "$w/src" rev-parse FETCH_HEAD)" = "$sha"
git -C "$w/src" checkout -q --detach FETCH_HEAD
cmp -s -- "$0" "$w/src/scripts/oracle-voice-studio.sh" ||
  { echo 'Скрипт не совпадает с указанным коммитом. Выкладка остановлена.'; exit 1; }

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
python3 - "$f" "$previous" <<'PY'
import sys
from pathlib import Path
p = Path(sys.argv[1])
previous = sys.argv[2]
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
replace('old=$(running)\n', f"""old=$(running)
web_get https://vvvion.space/api/health | python3 -c 'import json,sys; j=json.load(sys.stdin); sys.exit(not (j.get("ok") is True and j.get("db") is True and j.get("commit") == "{previous}"))'
""")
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
    test -s migrations/0099_chat_attempt_quota_tokens.sql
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
bash "$f" "$sha" "$image"
[[ $(live_ref) == "$sha" ]]
echo "VVVION_WEB_LIVE=$sha"
