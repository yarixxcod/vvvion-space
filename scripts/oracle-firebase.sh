#!/usr/bin/env bash
# Turns on Google push (FCM): takes the private key of the Firebase project from the keyboard, checks it at Google, writes it into .env and restarts web.
# The key is never printed. The site itself (the image) is not changed; when anything goes wrong the old .env comes back.
set -euo pipefail
umask 077
[[ $(id -u) == 0 ]] || { echo 'Запусти от root на сервере сайта.' >&2; exit 2; }
cd /srv/vvvion
[[ -f .env && ! -L .env && -f compose-oracle.yml ]] || { echo 'Не нашёл /srv/vvvion/.env. Это сервер сайта?' >&2; exit 2; }
exec 9>/run/lock/vvvion-firebase.lock
flock -n 9 || { echo 'Скрипт уже запущен.' >&2; exit 1; }
compose=(docker compose --env-file /dev/null -p vvvion-oracle -f compose-oracle.yml)
work=$(mktemp -d)
trap 'stty echo 2>/dev/null </dev/tty || true; rm -rf -- "$work"' EXIT
web=$("${compose[@]}" ps -q web)
[[ -n $web ]] || { echo 'Сайт сейчас не запущен, ничего не менял.' >&2; exit 1; }
image=$(docker inspect -f '{{.Image}}' "$web")
[[ $(docker image inspect -f '{{.Id}}' "$("${compose[@]}" config --images web)") == "$image" ]] || { echo 'Сайт запущен не из того образа, что в настройках. Сначала закончи обновление сайта. Ничего не менял.' >&2; exit 1; }

cat > "$work/read.py" <<'PY'
import base64, json, sys
text = ""
with open("/dev/tty", encoding="utf-8", errors="replace") as tty:
    while True:
        line = tty.readline()
        if not line: break
        text += line
        if len(text) > 20000: break
        if "}" in line:
            try: json.loads(text[text.index("{"):]); break
            except ValueError: pass
try: key = json.loads(text[text.index("{"):])
except ValueError: sys.exit("Это не похоже на файл ключа. Вставь всё содержимое целиком, от { до }. Ничего не менял.")
if "project_info" in key: sys.exit("Это google-services.json, он для GitHub. Сюда нужен другой файл: Service accounts, Generate new private key. Ничего не менял.")
if key.get("type") != "service_account" or not all(isinstance(key.get(k), str) and key[k] for k in ("project_id", "client_email", "private_key")):
    sys.exit("В файле не хватает полей ключа. Скачай его заново в Service accounts. Ничего не менял.")
keep = {k: key[k] for k in ("type", "project_id", "private_key_id", "private_key", "client_email", "client_id", "token_uri") if k in key}
print(base64.b64encode(json.dumps(keep).encode()).decode())
print(key["project_id"])
PY
echo 'Вставь содержимое файла ключа целиком и нажми Enter. На экране ничего не появится, так и должно быть.'
stty -echo </dev/tty
python3 "$work/read.py" > "$work/key"
stty echo </dev/tty
project=$(sed -n 2p "$work/key")
[[ $project =~ ^[a-z0-9-]{4,40}$ ]] || { echo 'Странное имя проекта. Ничего не менял.' >&2; exit 1; }

echo "Ключ прочитан, проект: $project. Проверяю его в Google…"
# A message that is only checked and goes to nobody.
sed -n 1p "$work/key" | docker exec -i "$web" node -e '
const {createSign}=require("node:crypto");
(async()=>{
  const key=JSON.parse(Buffer.from(require("node:fs").readFileSync(0,"utf8").trim(),"base64").toString("utf8"));
  const part=v=>Buffer.from(JSON.stringify(v)).toString("base64url"), now=Math.floor(Date.now()/1000);
  const head=part({alg:"RS256",typ:"JWT"})+"."+part({iss:key.client_email,scope:"https://www.googleapis.com/auth/firebase.messaging",aud:"https://oauth2.googleapis.com/token",iat:now,exp:now+3600});
  let sign; try { sign=createSign("RSA-SHA256").update(head).sign(key.private_key,"base64url"); } catch { console.log("Ключ внутри файла повреждён. Скачай его заново."); process.exit(1); }
  const wait=()=>AbortSignal.timeout(20000);
  const got=await fetch("https://oauth2.googleapis.com/token",{method:"POST",signal:wait(),body:new URLSearchParams({grant_type:"urn:ietf:params:oauth:grant-type:jwt-bearer",assertion:head+"."+sign})});
  const token=(await got.json().catch(()=>({}))).access_token;
  if(!token){console.log("Google не принял ключ (код "+got.status+"). Скачай новый в Service accounts."); process.exit(1);}
  const sent=await fetch("https://fcm.googleapis.com/v1/projects/"+key.project_id+"/messages:send",{method:"POST",signal:wait(),headers:{authorization:"Bearer "+token,"content-type":"application/json"},body:JSON.stringify({validate_only:true,message:{topic:"vvvion-check",data:{a:"b"}}})});
  if(sent.ok) return;
  const why=(await sent.json().catch(()=>({}))).error||{};
  console.log("Google принял ключ, но отправку не разрешил: "+sent.status+" "+String(why.status||"")+". Проверь, что в проекте включён Firebase Cloud Messaging API (V1)."); process.exit(1);
})().catch(()=>{console.log("Сервер не достучался до Google. Попробуй ещё раз."); process.exit(1);});
' || { echo 'Ничего не менял.'; exit 1; }
echo 'Google ключ принял.'

backup=$(mktemp -p /srv/vvvion .env.before-firebase.XXXXXXXX)
cp --preserve=mode,ownership -- .env "$backup"
chmod 600 "$backup"
python3 - "$work/key" <<'PY'
import os, re, sys, tempfile
from pathlib import Path
key, project = Path(sys.argv[1]).read_bytes().split(b"\n")[:2]
p = Path(".env"); st = p.stat()
data = re.sub(rb"(?m)^[ \t]*(?:export[ \t]+)?FIREBASE_(?:SERVICE_ACCOUNT_JSON|PROJECT_ID)[ \t]*=[^\r\n]*(?:\r?\n|\Z)", b"", p.read_bytes())
data += (b"\n" if data and not data.endswith(b"\n") else b"") + b"FIREBASE_PROJECT_ID=" + project + b"\nFIREBASE_SERVICE_ACCOUNT_JSON=" + key + b"\n"
fd, name = tempfile.mkstemp(prefix=".env.firebase.", dir=".")
try:
    with os.fdopen(fd, "wb") as f:
        os.fchown(f.fileno(), st.st_uid, st.st_gid); os.fchmod(f.fileno(), 0o600)
        f.write(data); f.flush(); os.fsync(f.fileno())
    os.replace(name, p)
finally:
    if os.path.exists(name): os.unlink(name)
PY
restart() { "${compose[@]}" up -d --no-deps --no-build --pull never --force-recreate web; }
back() {
  local copy; copy=$(mktemp -p /srv/vvvion .env.restore-firebase.XXXXXXXX)
  cp --preserve=mode,ownership -- "$backup" "$copy"; mv -T -- "$copy" .env
}
"${compose[@]}" config --format json | python3 -c '
import json, sys
env = json.load(sys.stdin)["services"]["web"].get("environment", {})
key, project = open(sys.argv[1]).read().split("\n")[:2]
sys.exit(not (env.get("FIREBASE_SERVICE_ACCOUNT_JSON") == key and env.get("FIREBASE_PROJECT_ID") == project))' "$work/key" || {
  back; echo 'Ключ не дошёл из .env до сайта, вернул как было. Пришли мне эту строку.' >&2; exit 1; }
check() {
  local now; now=$("${compose[@]}" ps -q web) || return 1
  [[ -n $now && $(docker inspect -f '{{.Image}}' "$now") == "$image" ]] || return 1
  docker exec "$now" node -e 'process.exit(process.env.FIREBASE_SERVICE_ACCOUNT_JSON ? 0 : 1)' || return 1
  curl -fsS --max-time 10 https://vvvion.space/api/health | python3 -c 'import json,sys; h=json.load(sys.stdin); sys.exit(not (h.get("ok") is True and h.get("db") is True))' 2>/dev/null
}
echo 'Перезапускаю сайт с ключом, это до минуты…'
if restart; then
  for _ in {1..40}; do
    if check; then echo "VVVION_FIREBASE_READY $project"; exit 0; fi
    sleep 3
  done
fi
back
restart || true
echo 'Сайт с ключом не поднялся, вернул прежние настройки. Пришли мне, что написано выше.' >&2
exit 1
