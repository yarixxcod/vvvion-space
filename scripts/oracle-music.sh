#!/usr/bin/env bash
# Take the image built and tested on GitHub, update the existing Oracle web service and then the proxy of backend.vvvion.space.
set -Eeuo pipefail
[[ $EUID == 0 && $(hostname -s) == vvvion-amd-micro && $(uname -m) == x86_64 && $# == 0 ]] ||
  { echo 'Запусти на VPS сайта от root, без аргументов.'; exit 1; }
umask 077
expected_release=cb42049b200df027e34b001dc4156f65dd6ac8f4
remote=ghcr.io/yarixxcod/vvvion-web@sha256:38203ae1ee7f53e0eb6e0806f0689201741950fad474f0af940939ef2ba835b3
# Releases this one was built on top of. Anything else is newer or unknown and is never overwritten.
known=(
  d09415409ece1d30d2f8f771cf799b81cf550945
  83162b2978f1a3f5371190a44831db3de77475fd
  010b1dd9c6da3eaa20a20b8a8894ae69fb35e580
  2e73e42d302167e967e91fc375f67684e5f4c0f8
  eb1fecc7a796535f3355b81b13f7ab96ba5751fa
  564b782e009f834cc44fc9d4c9090d3ca80e5b04
  e54a3aec1330018a07496144ec8f6f5345fdd432
  8a222ac3280cd9cd4f1c480cd523b0b5b8679f67
  35368e4aedd321a62fd8c7e1ef031a2f87c19ab2
  0fa5d4b8e03a9ae4acd5bad7fc4a250f95a51bc9
  b4f3ada59ae5bd11f445e3fc7dd1fd52884d129b
  3bbdd77e611a05b5563d6c8cda02d93ad645c367
  fe2e01d7f89cced15524e0a7aabe4d76e3419933
  758b42e3942831a0d18610e5b07ddfcaa6f047fb
  10d96724c229b436e8e63ba12fc313da0549df70
  99404079df45e1ffe36c4f543c6624c0733a44ee
  4734780634944ce2efd025a06981c44236948aa7
  f5ea5852b63b779b589ff8e285ee258730782c4e
  7ebd2b96ee6143db140596e1230cb111d86f4ab2
  1284b0f2b48b915473a8d8d0c47af7f4763d694c
  6626bb25fb060e233864d315c0ec63c259afe015
  565981b089b1b2bf7605624dc02a45a8ddc3c3cd
  ec303bd58ca1d2effd9c1c83a7dfffdf516438a0
  5be2daf586273725d8034508f741c7d01b105321
  8c57b42ec8a5af665212a48a2e76d23051fbd350
  040f6954ca0ed4439255776137283bb56e46b403
  7249b7955c9f109dec1924d235de6158d0b199f8
  df5133b7d174c388df5e7294f7cd577497be9379
  2daa8021f7879fd76c57733da7ab68daa53cd628
  4eba6e9f054661fb24a5a70fd360131aa48d61f0
  379e36501cc023ca508f9a6dae60704ce86c8d90
  c40e75a4549f148a16af25f572cfcdb916213c86
  c565e693463b8340fb43ec28e66100617253a522
  69f25cda9305927eef87cbab87190c1ea5318c71
  b6fd79db00600ab70ce71191a11874977063b8fc
  82b333be5df1734a82b19356eecf366dfd760dbd
  3019bd67c0bd7e722c5f54e9664a0346c69aa405
  1bb48d0c4dd783326fd82baa97eeecc53426c71c
  2aff83b291fe379ffcfbea2fc9a38225862ff6db
  c1013bacde92c7ebc08e6e9bb97e3f0575264cf5
  2aa25f1aa2c9fbfbc55a5262db754125f1d78066
  4857ae60ae4c7f2fe6cb7cd18b7759bf86d90cd9
  c06185f8a13f60abdc2ceea8a629bf185ec0a278
  8c8a39d356efdff732c555f4857deaec70f2e2df
  cc9639deea9f38b30a5ba051a1d1573587ba5b54
  2e17283902ffdd39eaac769e62473a4dae1b020e
  6f2cb194f2282c7db75039a94b3a3d46521d98be
  3c188096948460bf876296d8c08750e4ba6f176b
  7a246491a4d03a7c35a0947d49ad1bd90a20cba9
  a1119cfe7c52ebbd5806395caad70948c40a3414
  a2de9daed187218c3e93f2636b9fccd473162fe7
  2b69a0e60c6885757ea18edd2082e5764307ef7c
  a1f47e81494bce226e33fedb09bc481928c81f31 e246dedd74bc9bcad43e32ff1167c681c06d9f7b
  e0f5ca63d27c19fa82ec2530bb4bed53b1a937b8
  8165ae68fc4060df37dcd6a1cb34b930bd1d568a
  1b8dc1e2c20674e2f407ecc52b86941ae69aadf9
  4bfe46475357655b13b15c9d5698e3b0be76ff8c
  2ded06b3eb4ad4907dfff48cba324b6d2098e847)
live_ref() {
  curl --noproxy '*' -fsS --max-time 15 --resolve vvvion.space:443:127.0.0.1 https://vvvion.space/api/health |
    python3 -c 'import json,sys; j=json.load(sys.stdin); assert j.get("ok") is True and j.get("db") is True; print(j.get("commit",""))'
}
current=$(live_ref)
site_ready=0
if [[ "$current" == "$expected_release" ]]; then site_ready=1; echo "VVVION_WEB_LIVE=$current"; fi
previous=""
for item in "${known[@]}"; do if [[ "$current" == "$item" ]]; then previous=$item; fi; done
[[ -n "$previous" ]] || (( site_ready )) ||
  { echo "На сайте другой коммит: ${current:-неизвестен}. Ничего не изменено, пришли эту строку."; exit 1; }
exec 8>/run/lock/vvvion-local-build.lock
flock -n 8 || { echo 'Другое обновление уже идёт'; exit 1; }

# The key is typed here, not in the command: it stays out of the shell history and of the process list.
github_ok() {
  local repo code
  for repo in vvvion-space-android vvvion-space-desktop; do
    code=$(printf 'header = "Authorization: Bearer %s"\n' "$1" |
      curl -sS --max-time 20 -K - -o /dev/null -w '%{http_code}' "https://api.github.com/repos/yarixxcod/$repo/releases?per_page=1") || code=000
    [[ "$code" == 200 ]] || { echo "Ключ не подошёл к $repo (ответ $code)."; return 1; }
  done
}
github_token=""
env_file=/srv/vvvion/.env
[[ -f "$env_file" && ! -L "$env_file" ]]
if grep -Eq '^GITHUB_RELEASES_TOKEN=.+' "$env_file"; then
  echo 'Ключ GitHub для релизов уже есть.'
elif (( ! site_ready )) && [[ -t 0 ]]; then
  for attempt in 1 2 3; do
    printf 'Вставь ключ GitHub и нажми Enter (символы не видны). Без ключа просто Enter: '
    IFS= read -rs github_token || github_token=""
    echo
    [[ -n "$github_token" ]] || { echo 'Без ключа: сайт обновится, приложения останутся прежними.'; break; }
    if [[ "$github_token" =~ ^(github_pat_|ghp_)[A-Za-z0-9_]{20,300}$ ]] && github_ok "$github_token"; then echo 'Ключ подходит.'; break; fi
    github_token=""
  done
fi

# --- pay begin
# Top-ups through Crypto Pay. The key is typed here as well and never printed.
# 0: the key works, 1: it is refused, 2: nobody answered.
pay_ask() {
  local answer
  answer=$(printf 'header = "Crypto-Pay-API-Token: %s"\n' "$1" | curl -sS --max-time 20 --retry 1 -K - "$2/getMe" 2>/dev/null) || true
  python3 -c 'import json,sys
try: d=json.loads(sys.argv[1])
except ValueError: sys.exit(2)
sys.exit(0 if d.get("ok") is True else 1 if d.get("ok") is False else 2)' "$answer"
}
pay_ok() {
  local code=0
  pay_ask "$1" "${PAY_API:-https://pay.crypt.bot/api}" || code=$?
  [[ $code == 0 ]] && return 0
  if [[ $code == 2 ]]; then echo 'Crypto Pay сейчас не ответил серверу.'; return 2; fi
  if pay_ask "$1" "${PAY_TEST_API:-https://testnet-pay.crypt.bot/api}"; then echo 'Это ключ тестовой сети (@CryptoTestnetBot): настоящих денег по нему не приходит. Нужен ключ из @CryptoBot.'
  else echo 'Crypto Pay этот ключ не принял.'; fi
  return 1
}
# The key that already stands in .env, under its own name or under one a person would give it. Quotes and spaces around it do not matter.
pay_find() {
  python3 - "$env_file" <<'PAY_FIND'
import re, sys
rows = {}
for raw in open(sys.argv[1], encoding="utf-8", errors="replace"):
    m = re.match(r"\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$", raw)
    if m: rows[m[1].upper()] = m[2].strip("\"' \t")
key = re.compile(r"\d{1,20}:[A-Za-z0-9]{20,100}")
names = ["CRYPTOPAY_TOKEN"] + sorted(n for n in rows if n != "CRYPTOPAY_TOKEN" and re.search("CRYPT|CRIPT", n) and "TEST" not in n)
for name in names:
    if key.fullmatch(rows.get(name, "")):
        print(name, rows[name])
        break
PAY_FIND
}
# Writes the settings in one step; says "changed" or "same".
pay_save() {
  PAY_NEW_TOKEN="$pay_token" python3 - "$env_file" <<'PAY_SAVE'
import os, re, secrets, sys, tempfile
from pathlib import Path
p = Path(sys.argv[1])
st = p.stat()
data = p.read_bytes()
def line(name): return rb"(?m)^[ \t]*(?:export[ \t]+)?" + name.encode() + rb"[ \t]*=([^\r\n]*)(?:\r?\n|\Z)"
def now(name):
    rows = re.findall(line(name), data)
    return rows[-1].decode("utf-8", "replace") if rows else ""
want = {"CRYPTOPAY_ENABLED": "true", "PAY_TOPUP": "true"}
token = os.environ["PAY_NEW_TOKEN"]
if token: want.update(CRYPTOPAY_TOKEN=token, CRYPTOPAY_NETWORK="mainnet")
if not re.fullmatch(r"[A-Za-z0-9_-]{24,128}", now("CRYPTOPAY_WEBHOOK_SECRET").strip()): want["CRYPTOPAY_WEBHOOK_SECRET"] = secrets.token_hex(24)
want = {name: value for name, value in want.items() if now(name) != value}
if not want:
    print("same")
    sys.exit()
for name in want: data = re.sub(line(name), b"", data)
if data and not data.endswith(b"\n"): data += b"\n"
data += "".join(f"{name}={value}\n" for name, value in want.items()).encode("ascii")
fd, name = tempfile.mkstemp(prefix=".env.pay.", dir=str(p.parent))
try:
    with os.fdopen(fd, "wb") as f:
        os.fchown(f.fileno(), st.st_uid, st.st_gid)
        os.fchmod(f.fileno(), 0o600)
        f.write(data)
        f.flush()
        os.fsync(f.fileno())
    os.replace(name, p)
finally:
    if os.path.exists(name): os.unlink(name)
print("changed")
PAY_SAVE
}
pay_seen() {
  (cd "$(dirname "$env_file")" && docker compose --env-file /dev/null -p vvvion-oracle -f compose-oracle.yml config --format json) |
    python3 -c 'import json,sys; e=json.load(sys.stdin)["services"]["web"].get("environment",{}); sys.exit(not (e.get("CRYPTOPAY_TOKEN") and e.get("CRYPTOPAY_WEBHOOK_SECRET") and e.get("CRYPTOPAY_ENABLED") == "true" and e.get("PAY_TOPUP") == "true"))'
}
# compose-oracle.yml may hold its own values of the payment settings ("CRYPTOPAY_ENABLED: false"); they win over .env.
# Only these lines go away, and only if nothing else of the resulting configuration changes. The old file stays beside it.
pay_unpin() {
  python3 - "$(dirname "$env_file")/compose-oracle.yml" <<'PAY_UNPIN'
import json, os, re, shutil, subprocess, sys, tempfile, time
p = sys.argv[1]
home = os.path.dirname(p)
names = ("CRYPTOPAY_TOKEN", "CRYPTOPAY_ENABLED", "CRYPTOPAY_NETWORK", "CRYPTOPAY_WEBHOOK_SECRET", "PAY_TOPUP")
def config(path):
    out = subprocess.run(["docker", "compose", "--env-file", "/dev/null", "-p", "vvvion-oracle", "-f", path, "config", "--format", "json"], cwd=home, capture_output=True, text=True)
    if out.returncode: return None, None
    c = json.loads(out.stdout)
    env = c["services"]["web"].get("environment") or {}
    pay = {n: env.pop(n, None) for n in names}
    return c, pay
want = {}
for raw in open(os.path.join(home, ".env"), encoding="utf-8", errors="replace"):
    m = re.match(r"\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$", raw)
    if m and m[1] in names: want[m[1]] = m[2].strip("\"'")
# The service gets exactly what .env says: a value of its own, even a sound one, is not the one the address and the key are made of.
def lacks(pay): return ", ".join(n for n in names if (pay[n] or "").strip() != want.get(n, "") or n != "CRYPTOPAY_NETWORK" and not want.get(n)) or "-"
def good(pay): return lacks(pay) == "-"
before, pay = config(p)
if before is None: sys.exit("Не разобрал compose-oracle.yml, файл не менял.")
if good(pay): sys.exit(0)
row = re.compile(r"""^\s*(?:-\s*)?["']?(?:%s)["']?\s*(?:[:=].*)?$""" % "|".join(names))
rows = open(p, encoding="utf-8").read().splitlines(keepends=True)
web = []
inside = False
for i, text in enumerate(rows):
    bare = text.strip()
    deep = len(text) - len(text.lstrip(" "))
    if bare and not bare.startswith("#"):
        if re.match(r"^\s+web:\s*(#.*)?$", text) and not inside: inside, level = True, deep
        elif inside and deep <= level: inside = False
    web.append(inside)
found = [i for i, text in enumerate(rows) if row.match(text.rstrip("\r\n"))]
def left(rows, drop):
    kept = [text for i, text in enumerate(rows) if i not in drop]
    out = []
    for i, text in enumerate(kept):
        if re.match(r"^\s+environment:\s*(#.*)?$", text): # a list that lost its last line is not valid
            deep = len(text) - len(text.lstrip(" "))
            later = next((t for t in kept[i + 1:] if t.strip() and not t.strip().startswith("#")), "")
            much = len(later) - len(later.lstrip(" "))
            if not (much > deep or much == deep and later.lstrip().startswith("-")): continue
        out.append(text)
    return out
for drop in ([i for i in found if web[i]], found):
    if not drop: continue
    st = os.stat(p)
    fd, name = tempfile.mkstemp(prefix=".compose-pay.", suffix=".yml", dir=home)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write("".join(left(rows, set(drop))))
            f.flush(); os.fsync(f.fileno())
        after, now = config(name)
        if after != before or not good(now): continue
        os.chown(name, st.st_uid, st.st_gid); os.chmod(name, st.st_mode & 0o777)
        shutil.copy2(p, p + ".before-pay." + time.strftime("%Y%m%d%H%M%S"))
        os.replace(name, p)
        print("Старые значения оплаты в compose-oracle.yml мешали ключу из .env, убрал их.")
        sys.exit(0)
    finally:
        if os.path.exists(name): os.unlink(name)
print("Сервис web не получил:", lacks(pay) + ". Своих строк об оплате в compose-oracle.yml:", str(len(found)) + ".")
for i, text in enumerate(rows):
    if "env_file" in text: print("Файлы настроек:", " ".join(t.strip() for t in rows[i:i + 4] if "env" in t))
sys.exit(1)
PAY_UNPIN
}
pay_row() { sed -nE "s/^[[:space:]]*(export[[:space:]]+)?$1[[:space:]]*=[[:space:]]*([^[:space:]]*)[[:space:]]*\$/\2/p" "$env_file" | tail -n 1; }
# The running site already works with the key and the address of .env.
pay_live() {
  (cd "$(dirname "$env_file")" && docker compose --env-file /dev/null -p vvvion-oracle -f compose-oracle.yml exec -T web node -e 'const e=process.env, [key,hook]=require("node:fs").readFileSync(0,"utf8").split("\n"); process.exit(key && hook && e.CRYPTOPAY_TOKEN===key && e.CRYPTOPAY_WEBHOOK_SECRET===hook && e.CRYPTOPAY_ENABLED==="true" && e.PAY_TOPUP==="true" ? 0 : 1)') < <(pay_row CRYPTOPAY_TOKEN; pay_row CRYPTOPAY_WEBHOOK_SECRET) >/dev/null 2>&1
}
pay_token=""
pay_on=0
pay_name=""
read -r pay_name pay_token < <(pay_find) || true
if [[ -n "$pay_token" ]]; then
  echo "Ключ Crypto Pay найден в .env ($pay_name), проверяю…"
  pay_code=0; pay_ok "$pay_token" || pay_code=$?
  # Without an answer the settings are written all the same: the site asks Crypto Pay by itself every minute.
  if [[ $pay_code == 0 ]]; then echo 'Ключ рабочий, включаю пополнение.'; pay_on=1; elif [[ $pay_code == 2 ]]; then echo 'Включаю пополнение с этим ключом, сайт проверит его сам.'; pay_on=1; else pay_token=""; fi
fi
if (( pay_on )); then :
elif [[ -t 0 ]]; then
  echo 'Пополнение вублей: в Telegram открой @CryptoBot, Crypto Pay, Create App и скопируй API Token.'
  for attempt in 1 2 3; do
    printf 'Вставь ключ Crypto Pay и нажми Enter (символы не видны). Без ключа просто Enter: '
    IFS= read -rs pay_token || pay_token=""
    echo
    [[ -n "$pay_token" ]] || { echo 'Без ключа: пополнение останется выключенным.'; break; }
    if [[ "$pay_token" =~ ^[0-9]{1,20}:[A-Za-z0-9]{20,100}$ ]] && pay_ok "$pay_token"; then echo 'Ключ подходит.'; pay_on=1; break; fi
    echo 'Не подошёл, попробуй ещё раз.'
    pay_token=""
  done
fi
# --- pay end

sha=$expected_release
tag="vvvion-local:sha-$sha"
root=$(docker info --format '{{.DockerRootDir}}')
if (( ! site_ready )); then
for path in "$root" /tmp /var/lib/containerd; do
  [[ -d "$path" ]] || continue
  free=$(df -Pk -- "$path" | awk 'END{print $4}')
  (( free >= 4 * 1024 * 1024 )) ||
    { echo "Нужно 4 ГиБ свободного места на $path"; exit 1; }
done
fi

w=$(mktemp -d)
cleanup() {
  rm -rf -- "$w"
}
trap cleanup EXIT
git init -q "$w/src"
github=https://github.com/yarixxcod/vvvion-space.git
echo "Беру скрипты коммита $sha с GitHub…"
GIT_TERMINAL_PROMPT=0 git -C "$w/src" -c credential.helper= -c http.followRedirects=false fetch -q --depth=1 --no-tags "$github" "$sha"
test "$(git -C "$w/src" rev-parse FETCH_HEAD)" = "$sha"
git -C "$w/src" checkout -q --detach FETCH_HEAD

if (( ! site_ready )); then
if ! docker image inspect "$tag" >/dev/null 2>&1; then
  echo 'Скачиваю готовый образ, собранный на GitHub. Сайт продолжает работать…'
  # The image is public. An empty config keeps an old saved login from spoiling the request.
  mkdir "$w/docker"
  pulled=0
  for attempt in 1 2 3; do
    if DOCKER_CONFIG="$w/docker" docker pull --platform linux/amd64 "$remote"; then pulled=1; break; fi
    sleep 10
  done
  (( pulled )) || { echo 'Образ не скачался. Сайт не изменён, запусти команду ещё раз.'; exit 1; }
  test "$(docker image inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$remote")" = "$sha"
  docker tag "$remote" "$tag"
fi
test "$(docker image inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$tag")" = "$sha"
docker image inspect -f 'VVVION_LOCAL_IMAGE={{.Id}}' "$tag"
echo "VVVION_IMAGE_READY=$tag"

[[ $(live_ref) == "$previous" ]] || { echo "Сайт поменялся, пока скачивался образ. Рабочий контейнер не трогаю."; exit 1; }
f="$w/local-rollout.sh"
image=$(docker image inspect -f '{{.Id}}' "$tag")
cp -- "$w/src/scripts/vps-wave-rollout.sh" "$f"
printf '%s  %s\n' '77d933bc3ef85a4f8407e9a68580cd6632053f56ce6707773382099b086a0330' "$f" | sha256sum -c -
python3 - "$f" "$previous" <<'PY'
import sys
from pathlib import Path
p = Path(sys.argv[1])
s = p.read_text()
previous = sys.argv[2]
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
replace('old=$(running)\n', """old=$(running)
web_get https://vvvion.space/api/health | python3 -c 'import json,sys; j=json.load(sys.stdin); sys.exit(not (j.get("ok") is True and j.get("db") is True and j.get("commit") == "PREVIOUS"))'
""".replace("PREVIOUS", previous))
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
    test -s migrations/0100_studio_artifacts.sql
    test -s migrations/0101_provider_health.sql
    test -s migrations/0102_fx_and_mcp_tools.sql
    test -s migrations/0103_arena_wallets_releases.sql
    test -s migrations/0104_scheduled_jobs.sql
    test -s migrations/0105_music_lists.sql
    test -s migrations/0106_agent_tasks.sql
    test -s migrations/0107_linux_release.sql
    test -s migrations/0108_no_fixed_limits.sql
    test -s migrations/0109_kept_artifacts.sql
    test -s migrations/0110_circle_presence.sql
    test -s migrations/0111_stickers_podcasts.sql
    test -s migrations/0112_calls.sql
    test -s migrations/0113_referral_pay.sql
    test -s migrations/0124_promo_codes.sql
    test -s migrations/0125_connect_studio_voice.sql
    test -s migrations/0127_chat_seal.sql
    test -s migrations/0128_second_step.sql
    test -s migrations/0129_voice_library.sql
    test -s migrations/0130_call_proof.sql
    test -s migrations/0131_grab_access.sql
    test -s migrations/0132_ai_settings.sql
    test -s migrations/0133_pet.sql
    test -s migrations/0134_pet_look.sql
    test -s migrations/0135_disk_ai_files.sql
    test -s migrations/0136_music_sync.sql
    test -s migrations/0137_career.sql
    test -s migrations/0138_higher_ai_limits.sql
    test -s migrations/0139_browser_qr.sql
    test -s migrations/0140_later.sql
    test -s migrations/0141_novella.sql
    test -s migrations/0142_charts_alarms_crashes.sql
    test -s migrations/0143_moving_faces_away.sql
    test -s migrations/0144_music_remote_cards.sql
    test -s migrations/0146_music_online.sql
    test -s migrations/0147_music_trash.sql
    python3 -I /opt/vvvion/yt-dlp --version >/dev/null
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
web_get 'https://vvvion.space/studio' -o "$work/studio.html"
grep -Fq '<title>VVVion Video Studio</title>' "$work/studio.html"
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
if [[ -n "$github_token" ]]; then
  GITHUB_NEW_TOKEN="$github_token" python3 - "$env_file" <<'TOKEN_SAVE'
import os, re, sys, tempfile
from pathlib import Path
p = Path(sys.argv[1])
st = p.stat()
data = re.sub(rb"(?m)^GITHUB_RELEASES_TOKEN=[^\r\n]*(?:\r?\n|\Z)", b"", p.read_bytes())
line = b"GITHUB_RELEASES_TOKEN=" + os.environ["GITHUB_NEW_TOKEN"].encode("ascii") + b"\n"
fd, name = tempfile.mkstemp(prefix=".env.releases.", dir=str(p.parent))
try:
    with os.fdopen(fd, "wb") as f:
        os.fchown(f.fileno(), st.st_uid, st.st_gid)
        os.fchmod(f.fileno(), 0o600)
        f.write(data + (b"\n" if data and not data.endswith(b"\n") else b"") + line)
        f.flush()
        os.fsync(f.fileno())
    os.replace(name, p)
finally:
    if os.path.exists(name): os.unlink(name)
TOKEN_SAVE
  github_token=""
  if (cd /srv/vvvion && docker compose --env-file /dev/null -p vvvion-oracle -f compose-oracle.yml config --format json) |
      python3 -c 'import json,sys; sys.exit(not json.load(sys.stdin)["services"]["web"].get("environment",{}).get("GITHUB_RELEASES_TOKEN"))'; then
    echo 'VVVION_GITHUB_RELEASES_READY'
  else
    echo 'Ключ записан, но сервис web его не видит. Сайт обновится, пришли мне эту строку.'
  fi
fi
# One line switches the timers on. The old version ignores it, so a rollback needs no change here.
python3 - "$env_file" <<'TIMERS_SAVE'
import os, re, sys, tempfile
from pathlib import Path
p = Path(sys.argv[1])
st = p.stat()
data = p.read_bytes()
if not re.search(rb"(?m)^VVVION_SCHEDULER=", data):
    fd, name = tempfile.mkstemp(prefix=".env.timers.", dir=str(p.parent))
    try:
        with os.fdopen(fd, "wb") as f:
            os.fchown(f.fileno(), st.st_uid, st.st_gid)
            os.fchmod(f.fileno(), 0o600)
            f.write(data + (b"\n" if data and not data.endswith(b"\n") else b"") + b"VVVION_SCHEDULER=1\n")
            f.flush()
            os.fsync(f.fileno())
        os.replace(name, p)
    finally:
        if os.path.exists(name): os.unlink(name)
TIMERS_SAVE
(cd /srv/vvvion && docker compose --env-file /dev/null -p vvvion-oracle -f compose-oracle.yml config --format json) |
  python3 -c 'import json,sys; sys.exit(json.load(sys.stdin)["services"]["web"].get("environment",{}).get("VVVION_SCHEDULER") != "1")' ||
  { echo 'Таймеры не дошли из .env до сервиса web. Сайт не переключён, пришли эту строку.'; exit 1; }
# The key that seals messages and files. It is made once, here, and is never printed: without it sealed talks cannot be read.
python3 - "$env_file" <<'SEAL_SAVE'
import os, re, secrets, sys, tempfile
from pathlib import Path
p = Path(sys.argv[1])
st = p.stat()
data = p.read_bytes()
rows = re.findall(rb"(?m)^[ \t]*(?:export[ \t]+)?VVVION_CHAT_KEY[ \t]*=([^\r\n]*)", data)
if len(rows) > 1 or rows and not re.fullmatch(rb"[0-9a-f]{64}", rows[0].strip()):
    sys.exit("VVVION_CHAT_KEY в .env записан не так, как ожидалось. Ничего не менял, сайт не переключён.")
if not rows:
    fd, name = tempfile.mkstemp(prefix=".env.seal.", dir=str(p.parent))
    try:
        with os.fdopen(fd, "wb") as f:
            os.fchown(f.fileno(), st.st_uid, st.st_gid)
            os.fchmod(f.fileno(), 0o600)
            f.write(data + (b"\n" if data and not data.endswith(b"\n") else b"") + b"VVVION_CHAT_KEY=" + secrets.token_hex(32).encode() + b"\n")
            f.flush()
            os.fsync(f.fileno())
        os.replace(name, p)
    finally:
        if os.path.exists(name): os.unlink(name)
SEAL_SAVE
(cd /srv/vvvion && docker compose --env-file /dev/null -p vvvion-oracle -f compose-oracle.yml config --format json) |
  python3 -c 'import json,re,sys; sys.exit(not re.fullmatch("[0-9a-f]{64}", json.load(sys.stdin)["services"]["web"].get("environment",{}).get("VVVION_CHAT_KEY") or ""))' ||
  { echo 'Ключ шифрования не дошёл из .env до сервиса web. Сайт не переключён, пришли эту строку.'; exit 1; }
echo 'VVVION_CHAT_KEY_READY'
if (( pay_on )); then
  pay_save >/dev/null
  pay_token=""
  { pay_unpin && pay_seen; } || { pay_on=0; echo 'Ключ Crypto Pay записан, но сервис web его не видит. Сайт обновится, пришли мне эту строку.'; }
fi
bash "$f" "$sha" "$image"
[[ $(live_ref) == "$sha" ]]
elif (( pay_on )); then
  # The site is already new: only its settings change, and they go back if it does not come up.
  cp -p -- "$env_file" "$w/env.before"; cp -p -- /srv/vvvion/compose-oracle.yml "$w/compose.before"
  pay_save >/dev/null
  pay_token=""
  if ! pay_live; then
    web_up() {
      (cd /srv/vvvion && docker compose --env-file /dev/null -p vvvion-oracle -f compose-oracle.yml up -d --no-deps --no-build --pull never --force-recreate web) || return 1
      local n
      for n in {1..40}; do
        if [[ $(live_ref 2>/dev/null) == "$sha" ]]; then return 0; fi
        sleep 5
      done
      return 1
    }
    echo 'Перезапускаю сайт с пополнением, это около минуты…'
    if ! pay_unpin || ! pay_seen || ! web_up; then
      pay_on=0
      cp -p -- "$w/env.before" "$env_file.pay-back" && mv -f -- "$env_file.pay-back" "$env_file"
      cp -p -- "$w/compose.before" /srv/vvvion/compose-oracle.yml.pay-back && mv -f -- /srv/vvvion/compose-oracle.yml.pay-back /srv/vvvion/compose-oracle.yml
      web_up || { echo 'Сайт не поднялся после возврата прежних настроек. Пришли вывод выше.'; exit 1; }
      echo 'Пополнение не включилось, прежние настройки возвращены. Пришли вывод выше.'
    fi
  fi
fi
(( site_ready )) || echo "VVVION_WEB_LIVE=$sha"
if curl -fsS --retry 1 --max-time 15 https://rus.vvvion.space/api/health |
    python3 -c 'import json,sys; d=json.load(sys.stdin); assert d.get("ok") is True and d.get("db") is True and d.get("commit")==sys.argv[1]' "$sha" &&
   curl -fsS --retry 1 --max-time 15 https://rus.vvvion.space/forge -o "$w/forge-mirror.html" &&
   grep -Fq '<title>VVVion Forge</title>' "$w/forge-mirror.html"; then
  echo 'VVVION_FORGE_MIRROR_OK'
else
  echo 'Основной сайт обновлён; зеркало пока не подтвердило новый Forge.'
fi

if curl --noproxy '*' -fsS --max-time 15 --resolve vvvion.space:443:127.0.0.1 https://vvvion.space/api/auth/ok | grep -q '"ok":true'; then
  echo 'VVVION_SIGN_IN_OK'
else
  echo 'Вход не подтвердился. Пришли эту строку.'
fi

plan=$(curl --noproxy '*' -sS --max-time 15 --resolve vvvion.space:443:127.0.0.1 -o /dev/null -w '%{http_code}' https://vvvion.space/api/app/connect-plan) || plan=000
if [[ "$plan" == 401 ]]; then echo 'VVVION_DESKTOP_PLAN_OK'; else echo "Адрес подписки для приложения ответил $plan. Пришли эту строку."; fi

if curl --noproxy '*' -fsS --max-time 15 --resolve vvvion.space:443:127.0.0.1 'https://vvvion.space/?lang=ru' -o "$w/start.html" && grep -Fq 'id="landing-ask"' "$w/start.html" && grep -Fq 'id="prices"' "$w/start.html" && grep -Fq 'id="all"' "$w/start.html"; then
  echo 'VVVION_START_PAGE_OK'
else
  echo 'Новая главная для гостей не подтвердилась. Пришли эту строку.'
fi

echo 'Настраиваю сжатие и HSTS в Caddy…'
caddy_ok=1
bash "$w/src/scripts/vps-caddy-speed.sh" || { caddy_ok=0; echo 'Сайт обновлён, но Caddy остался прежним. Пришли вывод выше.'; }

echo 'Открываю чаты для приложения на backend.vvvion.space…'
mobile_ok=0
api() { curl --noproxy '*' -sS --max-time 15 --resolve backend.vvvion.space:443:127.0.0.1 -o /dev/null -w '%{http_code}' "$@" || echo 000; }
if bash "$w/src/scripts/vps-mobile-backend-caddy.sh" "$sha"; then
  rooms=$(api https://backend.vvvion.space/api/mobile/v1/circle/rooms)
  chats=$(api https://backend.vvvion.space/api/mobile/v1/ai/chats)
  options=$(api https://backend.vvvion.space/api/mobile/v1/ai/options)
  stories=$(api https://backend.vvvion.space/api/mobile/v1/circle/stories)
  story=$(api 'https://backend.vvvion.space/api/mobile/v1/circle/story?id=00000000-0000-4000-8000-000000000000')
  wall=$(api https://backend.vvvion.space/api/mobile/v1/circle/wall)
  account=$(api https://backend.vvvion.space/api/mobile/v1/account)
  calls=$(api https://backend.vvvion.space/api/mobile/v1/calls)
  fresh=""
  for path in music support notices storage projects bank shop studio voice connect/desk ai/settings apikeys grab pet calendar article leisure search; do fresh+="$(api "https://backend.vvvion.space/api/mobile/v1/$path") "; done
  login=$(api https://backend.vvvion.space/api/mobile/v1/login)
  if [[ "$rooms $chats $options $stories $story $wall $account $calls $fresh$login" == '401 401 401 401 401 401 401 401 401 401 401 401 401 401 200 401 401 401 401 401 401 401 401 401 401 200 200' ]]; then mobile_ok=1; echo 'VVVION_APP_CHATS_OK'; else
    echo "Чаты приложения ответили $rooms, $chats, $options, $stories, $story, $wall, $account, $calls, музыка, поддержка, уведомления, хранилище, проекты, кошелёк, магазин, видео, голос, Connect, настройки ИИ, API, загрузчик, вион, календарь, новости, Досуг, поиск: $fresh и $login вместо 401 (магазин и последние два 200). Пришли эту строку."
  fi
else
  echo 'Сайт обновлён, но адрес приложения остался прежним. Пришли вывод выше.'
fi

echo 'Жду первый запуск задач по расписанию (до 3 минут)…'
timers=0
for n in {1..36}; do
  if [[ $(docker logs vvvion-oracle-web-1 2>&1 | grep -Fc '[jobs] timers are running') -ge 1 ]]; then timers=1; break; fi
  sleep 5
done
if (( timers )); then echo 'VVVION_TIMERS_OK'; else
  echo 'Задачи пока не отметились. Последние строки журнала:'
  docker logs --tail 200 vvvion-oracle-web-1 2>&1 | grep -F '[jobs]' | tail -n 5 || :
fi
font=$(basename -- "$(ls "$w"/src/public/fonts/*.woff2 | head -n 1)")
if curl --noproxy '*' -fsS --max-time 15 --resolve vvvion.space:443:127.0.0.1 -o /dev/null -D "$w/font-headers" "https://vvvion.space/fonts/$font" && grep -qi '^cache-control:.*immutable' "$w/font-headers"; then
  echo 'VVVION_FONT_CACHE_OK'
else
  echo 'Кеш шрифтов не подтвердился.'
fi
if (( pay_on )); then
  topup=$(curl --noproxy '*' -fsS --max-time 30 --resolve vvvion.space:443:127.0.0.1 https://vvvion.space/api/vubli/packages | python3 -c 'import json,sys; print(json.load(sys.stdin).get("payment",""))' 2>/dev/null) || topup=""
  if [[ "$topup" == ready ]]; then echo 'VVVION_TOPUP_READY'; else echo "Пополнение включено, но сайт отвечает «${topup:-нет ответа}». Пришли эту строку."; fi
  hook=$(pay_row CRYPTOPAY_WEBHOOK_SECRET)
  # A request without a signature: a site that knows the address says 401, one that does not says 404.
  knock() { printf 'url = "https://vvvion.space/api/webhooks/cryptopay/%s"\n' "$hook" | curl --noproxy '*' -sS --max-time 20 "$@" -X POST -d '{}' -o /dev/null -w '%{http_code}' -K - || echo 000; }
  near=$(knock --resolve vvvion.space:443:127.0.0.1)
  # The address is kept open by a block of the Caddyfile (docs/oracle-cryptopay-ru.md). If it is gone, it is put back.
  if [[ "$near" != 401 && -f "$w/src/scripts/oracle-webhook.sh" ]]; then bash "$w/src/scripts/oracle-webhook.sh" || true; near=$(knock --resolve vvvion.space:443:127.0.0.1); fi
  far=$(knock)
  if [[ "$near $far" == '401 401' ]]; then echo 'VVVION_WEBHOOK_READY'
  else
    inner=$(printf '%s' "$hook" | (cd /srv/vvvion && docker compose --env-file /dev/null -p vvvion-oracle -f compose-oracle.yml exec -T web node -e 'const s=require("node:fs").readFileSync(0,"utf8"); fetch("http://127.0.0.1:"+(process.env.PORT||8080)+"/api/webhooks/cryptopay/"+s,{method:"POST",body:"{}"}).then(r=>console.log(r.status+(process.env.CRYPTOPAY_WEBHOOK_SECRET===s?", код совпал":", код другой"))).catch(()=>console.log("нет ответа"))') 2>/dev/null) || inner='нет ответа'
    echo "Адрес для CryptoBot ответил: сервер $near, снаружи $far, внутри $inner. Пришли эту строку."
  fi
  echo 'Чтобы вубли приходили сразу после оплаты, вставь этот адрес в @CryptoBot: Crypto Pay, My Apps, твоё приложение, Webhooks, Enable. Никому его не показывай. Строки ниже склей в одну:'
  echo "https://vvvion.space/api/webhooks/cryptopay/$hook" | fold -w 30
else
  echo 'Пополнение вублей выключено: нет ключа Crypto Pay. Запусти эту же команду ещё раз, когда он будет.'
fi
# --- push begin
# Notifications of Google for the app: the key is tried with a message that Google only checks and sends to nobody. The key itself is never printed.
push_says() {
  docker exec -i "${1:-vvvion-oracle-web-1}" node - <<'PUSH_CHECK'
const { createSign } = require("node:crypto"), { readFileSync } = require("node:fs");
const FOR = "space-vvvion-app"; // the project the Android app belongs to
const say = (text) => { console.log(text); process.exit(0); };
const parse = (raw) => { try { const key = JSON.parse(raw.trim().startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8")); return key && key.client_email && key.private_key ? key : null; } catch { return null; } };
(async () => {
  const raw = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || "").trim();
  let key = raw ? parse(raw) : null;
  for (const path of [".data/firebase-admin.json", "firebase-admin.json", ".output/firebase-admin.json", ".output/server/firebase-admin.json"]) if (!key) try { key = parse(readFileSync(path, "utf8")); } catch { /* not here */ }
  if (!key) say(raw ? "Ключ Google в .env не читается: он вставлен не целиком. В приложение 4.24 уведомления не придут, пока это не исправлено." : "Ключа Google в .env сайт не видит. В приложение 4.24 уведомления не придут, пока это не исправлено.");
  const project = (process.env.FIREBASE_PROJECT_ID || "").trim() || key.project_id;
  if (project !== FOR || (key.project_id && key.project_id !== FOR)) say("Ключ Google от другого проекта (" + project + "), а приложение живёт в " + FOR + ". В приложение 4.24 уведомления не придут, пока это не исправлено.");
  const part = (value) => Buffer.from(JSON.stringify(value)).toString("base64url"), now = Math.floor(Date.now() / 1000);
  const head = part({ alg: "RS256", typ: "JWT" }) + "." + part({ iss: key.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 });
  let sign; try { sign = createSign("RSA-SHA256").update(head).sign(key.private_key, "base64url"); } catch { say("Ключ Google в .env повреждён. Скачай новый в Firebase, Service accounts."); }
  const wait = () => AbortSignal.timeout(20000);
  const got = await fetch("https://oauth2.googleapis.com/token", { method: "POST", signal: wait(), body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: head + "." + sign }) });
  const token = (await got.json().catch(() => ({}))).access_token;
  if (!token) say("Google не принял ключ (код " + got.status + "). Скачай новый в Firebase, Service accounts.");
  const sent = await fetch("https://fcm.googleapis.com/v1/projects/" + project + "/messages:send", { method: "POST", signal: wait(), headers: { authorization: "Bearer " + token, "content-type": "application/json" }, body: JSON.stringify({ validate_only: true, message: { topic: "vvvion-check", data: { a: "b" } } }) });
  if (sent.ok) say("VVVION_FIREBASE_OK");
  const why = (await sent.json().catch(() => ({}))).error || {};
  say("Google принял ключ, но отправку не разрешил: " + sent.status + " " + String(why.status || "") + ". Включи в проекте Firebase Cloud Messaging API (V1).");
})().catch(() => say("Сервер не достучался до Google. В приложение 4.24 уведомления не придут, пока это не исправлено."));
PUSH_CHECK
}
# --- push end
push_says || echo 'Проверка ключа Google не запустилась. На сайт это не влияет.'
if (( caddy_ok && timers && mobile_ok )); then echo 'ГОТОВО'; fi
