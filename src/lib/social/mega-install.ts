import { AGENT_VERSION } from "./mega-agent-source.ts";
import { agentPortOk, diskNameOk, hostOk, siteOrigin } from "./mega-plan.ts";

const UNIT = "/etc/systemd/system/vvvion-mega.service";
const BASE = "/opt/vvvion-mega";
const HEX = /^[a-f0-9]{32,64}$/;

function shellArg(input: string): string {
  return "'" + input.replaceAll("'", "'\"'\"'") + "'";
}

const SECURE_UNIT = `[Unit]
Description=VVVion Megadisk
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
Environment=MEGA_ROOT=/var/lib/vvvion-mega/$DISK
Environment=MEGA_TOKEN=$TOKEN
Environment=MEGA_PORT=$PORT
Environment=MEGA_CERT=$CERT
Environment=MEGA_KEY=$KEY
Environment=MEGA_FLOOR=$FLOOR
ExecStart=$PYTHON /opt/vvvion-mega/agent.py
Restart=on-failure
RestartSec=2
UMask=0077
NoNewPrivileges=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
`;

/** An actual HTTPS handshake over loopback, with the same identity check as the site. */
const LOOPBACK = String.raw`"$PYTHON" - "$PORT" "$IDENTITY" "$MODE" "$CERT" <<'PY'
import http.client, os, socket, ssl, sys, time
port, identity, mode, cert = sys.argv[1:]
ctx = ssl.create_default_context(cafile=cert if mode == "pinned" else None)
for _ in range(10):
    try:
        with socket.create_connection(("127.0.0.1", int(port)), timeout=2) as tcp:
            with ctx.wrap_socket(tcp, server_hostname=identity) as conn:
                req = "GET /health HTTP/1.0\r\nAuthorization: Bearer " + os.environ["TOKEN"] + "\r\n\r\n"
                conn.sendall(req.encode("ascii"))
                res = http.client.HTTPResponse(conn)
                res.begin()
                if res.status == 200:
                    print(res.read().decode("utf-8"))
                    raise SystemExit(0)
    except OSError:
        time.sleep(0.4)
raise SystemExit("HTTPS health check failed")
PY
`;

const OPEN_PORT = String.raw`if command -v ufw >/dev/null 2>&1 &&
    LC_ALL=C ufw status 2>/dev/null | head -n 1 | grep -q "Status: active"; then
  ufw allow "$PORT"/tcp >/dev/null
fi
`;

const RECOVER = `rollback() {
  if [ -f "$STAGE/old-agent" ]; then install -m 700 "$STAGE/old-agent" ${BASE}/agent.py; else rm -f ${BASE}/agent.py; fi
  if [ -f "$STAGE/old-unit" ]; then
    install -m 600 "$STAGE/old-unit" ${UNIT}
    systemctl daemon-reload
    systemctl restart vvvion-mega.service
  else
    systemctl disable --now vvvion-mega.service >/dev/null 2>&1 || true
    rm -f ${UNIT}
    systemctl daemon-reload
  fi
}
`;

function selfSigned(san: string) {
  return `openssl req -x509 -nodes -newkey rsa:2048 -sha256 -days 365 \\
  -subj /CN=VVVion-Mega -addext "subjectAltName=${san}" \\
  -keyout "$KEY" -out "$CERT" >/dev/null 2>&1
`;
}

export type MegaInstall = {
  disk: string;
  port: number;
  token: string;
  python: string;
  host: string;
  ip: string;
  domain: string | null;
  floor: number;
  stage: string;
};

function stagePath(stage: string) {
  if (!/^[a-f0-9]{32}$/.test(stage)) throw new Error("Параметры обновления не подходят");
  return `${BASE}/.tls-${stage}`;
}

export function installShell(data: MegaInstall): string {
  const { disk, port, token, python, domain, host, ip, floor, stage } = data;
  if (!diskNameOk(disk) || !agentPortOk(port) || !HEX.test(token) ||
      !/^\/[A-Za-z0-9._/+-]+$/.test(python) || !hostOk(host) || !/^[\d.]+$/.test(ip) ||
      (domain && !hostOk(domain)) || !Number.isSafeInteger(floor) || floor < 0) {
    throw new Error("Параметры агента не подходят");
  }
  const names = [...new Set([domain, host === ip ? null : host].filter(Boolean))];
  const san = [`IP:${ip}`, ...names.map((name) => `DNS:${name}`)].join(",");
  return `set -eu
umask 077
STAGE=${stagePath(stage)}
exec 9>${BASE}/.install-lock
flock -n 9 || { echo "install-busy"; exit 1; }
test -s "$STAGE/new-agent"
mkdir -p /var/lib/vvvion-mega/${disk}
DISK=${shellArg(disk)}
PORT=${port}
TOKEN=${shellArg(token)}
export TOKEN
PYTHON=${shellArg(python)}
DOMAIN=${shellArg(domain || "")}
IDENTITY=${shellArg(host)}
FLOOR=${floor}
MODE=pinned
DETAIL=
CERT="$STAGE/cert.pem"
KEY="$STAGE/key.pem"
if [ -n "$DOMAIN" ]; then
  CERT_NAME="vvvion-mega-$DOMAIN"
  LINEAGE="/etc/letsencrypt/live/$CERT_NAME"
  if ! command -v certbot >/dev/null 2>&1 && command -v apt-get >/dev/null 2>&1; then
    timeout 75 sh -c 'export DEBIAN_FRONTEND=noninteractive; apt-get update -qq && apt-get install -y -qq certbot' >"$STAGE/acme.log" 2>&1 || true
  fi
  if command -v certbot >/dev/null 2>&1 &&
    timeout 75 certbot certonly --standalone --preferred-challenges http --non-interactive --agree-tos \\
      --register-unsafely-without-email --keep-until-expiring --cert-name "$CERT_NAME" -d "$DOMAIN" >"$STAGE/acme.log" 2>&1 &&
    test -r "$LINEAGE/fullchain.pem" && test -r "$LINEAGE/privkey.pem"; then
    CERT="$LINEAGE/fullchain.pem"
    KEY="$LINEAGE/privkey.pem"
    MODE=letsencrypt
    IDENTITY="$DOMAIN"
  elif grep -Eiq 'address already in use|could not bind|port 80' "$STAGE/acme.log" 2>/dev/null; then
    DETAIL=port80
  elif grep -Eiq 'rate limit|too many certificates|too many failed' "$STAGE/acme.log" 2>/dev/null; then
    DETAIL=rate
  elif grep -Eiq 'dns problem|nxdomain|unauthorized|timeout|connection refused' "$STAGE/acme.log" 2>/dev/null; then
    DETAIL=dns
  else
    DETAIL=acme
  fi
fi
if [ "$MODE" = pinned ]; then
${selfSigned(san)}fi
${OPEN_PORT}
if [ -f ${BASE}/agent.py ]; then cp -p ${BASE}/agent.py "$STAGE/old-agent"; fi
if [ -f ${UNIT} ]; then cp -p ${UNIT} "$STAGE/old-unit"; fi
${RECOVER}
activated=0
trap 'if [ "$activated" = 1 ]; then rollback; fi' EXIT
activated=1
install -m 700 "$STAGE/new-agent" ${BASE}/agent.py
cat > "$STAGE/new-unit" <<EOF_UNIT
${SECURE_UNIT}EOF_UNIT
install -m 600 "$STAGE/new-unit" ${UNIT}
systemctl daemon-reload
systemctl enable vvvion-mega.service >/dev/null
systemctl restart vvvion-mega.service
${LOOPBACK}
if [ "$MODE" = letsencrypt ]; then
  install -d -m 755 /etc/letsencrypt/renewal-hooks/deploy
  cat > /etc/letsencrypt/renewal-hooks/deploy/vvvion-mega <<'EOF_HOOK'
#!/bin/sh
test -n "${"$"}{RENEWED_LINEAGE:-}" &&
  grep -Fxq "Environment=MEGA_CERT=$RENEWED_LINEAGE/fullchain.pem" ${UNIT} &&
  systemctl try-restart vvvion-mega.service
exit 0
EOF_HOOK
  chmod 755 /etc/letsencrypt/renewal-hooks/deploy/vvvion-mega
  systemctl enable --now certbot.timer >/dev/null 2>&1
fi
printf 'MEGA_MODE=%s\nMEGA_DETAIL=%s\n' "$MODE" "$DETAIL"
openssl x509 -in "$CERT" -outform PEM
activated=0
`;
}

export function finalizeInstall(stage: string, restore: boolean): string {
  return `set -eu
STAGE=${stagePath(stage)}
exec 9>${BASE}/.install-lock
flock -w 10 9
cmp -s "$STAGE/new-unit" ${UNIT}
${restore ? `${RECOVER}
rollback
rm -rf "$STAGE"
` : `old_cert=$(sed -n 's|^Environment=MEGA_CERT=||p' "$STAGE/old-unit" 2>/dev/null || true)
case "$old_cert" in
  ${BASE}/.tls-*/cert.pem)
    previous=${"$"}{old_cert%/cert.pem}
    if [ "$previous" != "$STAGE" ]; then rm -f "$previous/cert.pem" "$previous/key.pem"; rmdir "$previous" 2>/dev/null || true; fi
    ;;
esac
rm -f "$STAGE/old-unit" "$STAGE/old-agent" "$STAGE/new-unit" "$STAGE/new-agent" "$STAGE/acme.log"
`}`;
}

/** The one-use enrollment ticket authorizes the certificate uploaded by the owner. */
export function puttyScript(site: string, ticket: string): string {
  const origin = siteOrigin(site);
  if (!origin.startsWith("https://") || !HEX.test(ticket)) throw new Error("Скрипт собран неверно");
  return `#!/bin/sh
set -eu
umask 077
SITE=${shellArg(origin)}
TICKET=${shellArg(ticket)}
test "$(id -u)" -eq 0 || { echo "Запустите от root"; exit 1; }
PYTHON=$(command -v python3)
command -v openssl >/dev/null
command -v systemctl >/dev/null
mkdir -p ${BASE} /var/lib/vvvion-mega
exec 9>${BASE}/.install-lock
flock -n 9
test ! -e ${BASE}/agent.py || { echo "Мегадиск уже установлен"; exit 1; }
IP=$(curl -4 -fsS --max-time 8 https://api.ipify.org)
case "$IP" in ""|*[!0-9.]*) echo "Не вижу публичный IPv4"; exit 1;; esac
HDR=$(mktemp)
STAGE=${BASE}/enrollment
mkdir -m 700 "$STAGE"
ok=0
trap 'rm -f "$HDR"; if [ "$ok" = 0 ]; then systemctl disable --now vvvion-mega.service >/dev/null 2>&1 || true; rm -f ${BASE}/agent.py ${UNIT}; rm -rf "$STAGE"; systemctl daemon-reload; fi' EXIT
curl -fsS --max-time 30 -D "$HDR" -o ${BASE}/agent.py "$SITE/api/mega/join?ticket=$TICKET"
TOKEN=$(tr -d '\r' < "$HDR" | awk 'tolower($1)=="x-mega-token:" {print $2}')
DISK=$(tr -d '\r' < "$HDR" | awk 'tolower($1)=="x-mega-disk:" {print $2}')
PORT=$(tr -d '\r' < "$HDR" | awk 'tolower($1)=="x-mega-port:" {print $2}')
test -n "$TOKEN" && test -n "$DISK" && test -n "$PORT"
export TOKEN
CERT="$STAGE/cert.pem"
KEY="$STAGE/key.pem"
FLOOR=0
MODE=pinned
IDENTITY="$IP"
${selfSigned("IP:$IP")}
cat > ${UNIT} <<EOF_UNIT
${SECURE_UNIT}EOF_UNIT
${OPEN_PORT}
systemctl daemon-reload
systemctl enable --now vvvion-mega.service >/dev/null
${LOOPBACK}
"$PYTHON" - "$TICKET" "$IP" "$PORT" "$CERT" ${AGENT_VERSION} > "$STAGE/enroll.json" <<'PY'
import json, sys
ticket, host, port, cert, version = sys.argv[1:]
with open(cert, encoding="ascii") as handle:
    print(json.dumps(dict(ticket=ticket, host=host, port=int(port), cert=handle.read(), version=int(version))))
PY
curl -fsS --max-time 35 -X POST "$SITE/api/mega/join" -H 'content-type: application/json' --data-binary "@$STAGE/enroll.json"
rm -f "$STAGE/enroll.json"
ok=1
echo "Диск появился в панели"
`;
}
