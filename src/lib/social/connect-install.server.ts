import { createRequire } from "node:module";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { getSql } from "@/lib/db";
import { lookupPublic } from "@/lib/security/net-guard";
import { hostFingerprint, hostKeyMatches } from "@/lib/social/mega-host-key";
import { type ConnectPlan } from "./connect-plan";
import { connectNodeToken } from "./connect-token.server";
import agentSource from "../../../scripts/connect/agent.py?raw";
import bootstrapSource from "../../../scripts/connect/bootstrap.py?raw";
const require = createRequire(import.meta.url);
const ROOT = "/opt/vvvion-connect";
type Conn = {
  on: (name: string, callback: (value?: any) => void) => void;
  connect: (options: Record<string, unknown>) => void;
  end: () => void;
  exec: (command: string, callback: (error: Error | null, stream: any) => void) => void;
  sftp: (callback: (error: Error | null, sftp: any) => void) => void;
};
async function session(
  plan: ConnectPlan,
  scan = false,
): Promise<{ conn: Conn; fingerprint: string }> {
  const [address] = await lookupPublic(plan.host);
  const mod = require("ssh2") as { Client: new () => Conn };
  const conn = new mod.Client();
  return new Promise((resolve, reject) => {
    let settled = false;
    let fingerprint = "";
    const timer = setTimeout(() => finish(new Error("Сервер не ответил по SSH")), 15000);
    function finish(error?: Error) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) {
        conn.end();
        reject(error);
      } else resolve({ conn, fingerprint });
    }
    conn.on("error", () =>
      finish(new Error("SSH: проверьте адрес, пароль или ключ и отпечаток сервера")),
    );
    conn.on("ready", () => finish());
    conn.connect({
      host: address,
      port: plan.sshPort,
      username: plan.username,
      readyTimeout: 12000,
      password: scan
        ? undefined
        : /BEGIN [A-Z0-9 ]*PRIVATE KEY/.test(plan.secret)
          ? undefined
          : plan.secret,
      privateKey: scan
        ? undefined
        : /BEGIN [A-Z0-9 ]*PRIVATE KEY/.test(plan.secret)
          ? plan.secret
          : undefined,
      hostVerifier: (key: Buffer) => {
        fingerprint = hostFingerprint(key);
        if (scan) {
          finish();
          queueMicrotask(() => conn.end());
          return false;
        }
        return hostKeyMatches(plan.fingerprint, key);
      },
    });
  });
}
function command(conn: Conn, text: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      conn.end();
      reject(new Error("SSH-команда не завершилась"));
    }, 20000);
    conn.exec(text, (error, stream) => {
      if (error) {
        clearTimeout(timer);
        reject(new Error("Команда SSH не запустилась"));
        return;
      }
      let out = "";
      stream.on("data", (data: Buffer) => {
        out = (out + data.toString()).slice(-16000);
      });
      stream.stderr.on("data", (data: Buffer) => {
        out = (out + data.toString()).slice(-16000);
      });
      stream.on("close", (code: number) => {
        clearTimeout(timer);
        if (code !== 0)
          reject(
            new Error(
              out.trim() || "Проверка сервера не пройдена: проверьте root, Python 3, systemd и свободные порты",
            ),
          );
        else resolve(out);
      });
      stream.on("error", () => {
        clearTimeout(timer);
        reject(new Error("Команда SSH прервана"));
      });
    });
  });
}
function write(conn: Conn, path: string, value: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      conn.end();
      reject(new Error("SFTP: превышено время записи"));
    }, 12000);
    conn.sftp((error, sftp) => {
      if (error) {
        clearTimeout(timer);
        reject(new Error("SFTP недоступен"));
        return;
      }
      sftp.writeFile(path, Buffer.from(value), { mode: 0o600 }, (err: Error | null) => {
        clearTimeout(timer);
        sftp.end();
        if (err) reject(new Error("Файл установщика не записался"));
        else resolve();
      });
    });
  });
}
const nodeIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const liveUnit = (id: string) => `vvvion-connect-install-${id}.service`;
type Installed = { id: string; run: string };

async function inspect(conn: Conn): Promise<Installed | null> {
  const result = await command(conn, `python3 - <<'CONNECT_INSPECT'
import json
from pathlib import Path
root = Path('/opt/vvvion-connect')
if root.is_symlink() or (root.exists() and not root.is_dir()):
    print('{"kind":"foreign"}')
elif not root.exists():
    print('{"kind":"fresh"}')
else:
    try:
        path = root / 'settings.json'
        if path.is_symlink() or not path.is_file() or path.stat().st_size > 64000:
            raise ValueError()
        data = json.loads(path.read_text())
        print(json.dumps({"kind":"managed","id":data.get("nodeId"),"token":data.get("token"),"run":data.get("run")}))
    except (OSError, ValueError):
        print('{"kind":"foreign"}')
CONNECT_INSPECT`);
  const info = JSON.parse(result) as { kind: string; id?: string; token?: string; run?: string };
  if (info.kind === "fresh") return null;
  if (!info.id || !nodeIdPattern.test(info.id) || typeof info.token !== "string")
    throw Error("Каталог /opt/vvvion-connect уже существует, но его принадлежность VVVion не подтверждена");
  const expected = Buffer.from(connectNodeToken(info.id));
  const token = Buffer.from(info.token);
  if (token.length !== expected.length || !timingSafeEqual(token, expected))
    throw Error("Этот VPS зарегистрирован другой установкой Connect");
  return { id: info.id, run: typeof info.run === "string" && nodeIdPattern.test(info.run) ? info.run : info.id };
}

function preflight(plan: ConnectPlan, previous: Installed | null) {
  return `set -eu
fail() { echo "$1" >&2; exit 1; }
[ "$(id -u)" = 0 ] || fail "Нужен SSH-доступ root"
for tool in systemctl python3 apt-get flock; do
  command -v "$tool" >/dev/null || fail "На VPS отсутствует $tool"
done
[ ! -e /etc/sing-box/config.json ] || fail "Найдена отдельная конфигурация sing-box"
! systemctl is-active --quiet sing-box.service || fail "На VPS работает отдельный sing-box"
${previous
  ? `! systemctl is-active --quiet ${liveUnit(previous.run)} || fail "Предыдущая установка ещё выполняется"`
  : `[ ! -e ${ROOT} ] && [ ! -L ${ROOT} ] || fail "Каталог Connect уже занят"
for service in vvvion-connect.service vvvion-connect-agent.service; do
  [ "$(systemctl show -p LoadState --value "$service")" = not-found ] || fail "Служба $service уже существует"
done`}
python3 - <<'CONNECT_CHECK'
import socket, shutil, os, platform, sys
if platform.machine() not in ('x86_64','aarch64'):
    sys.exit('Поддерживаются только x86_64 и aarch64')
if shutil.disk_usage('/opt').free < 3*1024**3:
    sys.exit('Нужно 3 ГБ свободного места в /opt')
if os.sysconf('SC_PAGE_SIZE')*os.sysconf('SC_PHYS_PAGES') < 700*1024**2:
    sys.exit('Недостаточно оперативной памяти для сборки sing-box')
def check(family, kind, host, port, name):
    try:
        with socket.socket(family, kind) as sock:
            sock.bind((host,port))
    except OSError as error:
        sys.exit(f'{name} {port}: {error.strerror}')
${previous ? "" : portChecks(plan)}
CONNECT_CHECK
`;
}

function portChecks(plan: Pick<ConnectPlan, "protocol" | "port">) {
  const transport = plan.protocol === "hy2" ? "UDP" : "TCP";
  return `check(socket.AF_INET6,socket.${transport === "UDP" ? "SOCK_DGRAM" : "SOCK_STREAM"},'::',${plan.port},'${transport}')
check(socket.AF_INET,socket.SOCK_STREAM,'127.0.0.1',10085,'Статистика TCP')`;
}

async function ownedNode(id: string, host: string) {
  const sql = await getSql();
  const [node] = await sql<{ uri: string; enabled: boolean; protocol: string }>`
    select uri,enabled,protocol from vpn_nodes where id=${id} and host=${host}
  `;
  return node;
}

export async function probeServer(data: ConnectPlan) {
  if (!data.fingerprint) {
    const { conn, fingerprint } = await session(data, true);
    conn.end();
    return { fingerprint, ready: false, previous: "" };
  }
  const { conn, fingerprint } = await session(data);
  try {
    const previous = await inspect(conn);
    if (previous) {
      const node = await ownedNode(previous.id, data.host);
      if (!node) throw Error("Найдена установка Connect, но запись узла с этим адресом отсутствует в панели");
      if (node.enabled || !node.uri.startsWith("connect-pending:"))
        return { fingerprint, ready: false, previous: previous.id, active: true };
    }
    try {
      await command(conn, preflight(data, previous));
    } catch (error) {
      if (!previous) throw error;
      return {
        fingerprint,
        ready: false,
        previous: previous.id,
        diagnostic: error instanceof Error ? error.message : "Проверка VPS не пройдена",
      };
    }
    return { fingerprint, ready: true, previous: previous?.id || "" };
  } finally {
    conn.end();
  }
}

export async function installServer(data: ConnectPlan, replaceId: string) {
  if (!data.fingerprint) throw Error("Сначала проверьте и подтвердите отпечаток SSH");
  if (data.tls === "reality") await lookupPublic(data.handshake);
  const { conn } = await session(data);
  const attempt = crypto.randomUUID();
  const staging = `/opt/.vvvion-connect-stage-${attempt}`;
  const backup = `/opt/vvvion-connect-backup-${attempt}`;
  let freshId = "";
  try {
    const previous = await inspect(conn);
    if ((previous?.id || "") !== replaceId)
      throw Error("Состояние VPS изменилось. Повторите проверку перед установкой");
    if (previous) {
      const node = await ownedNode(previous.id, data.host);
      if (!node || node.enabled || !node.uri.startsWith("connect-pending:"))
        throw Error("Переустановка доступна только для незавершённого узла Connect");
      if (node.protocol !== data.protocol) throw Error("Для переустановки выберите прежний протокол узла");
    }
    await command(conn, preflight(data, previous));
    const sql = await getSql();
    const id = previous?.id || crypto.randomUUID();
    const token = connectNodeToken(id);
    if (!previous) {
      await sql`insert into vpn_nodes(id,name,uri,host,protocol,country,city,enabled,maintenance,shared_cut,load_note)
        values(${id},${data.name},${"connect-pending://" + id},${data.host},${data.protocol},${data.country},${data.city},false,true,true,'Установка: подготовка')`;
      freshId = id;
    }
    await command(conn, `umask 077; mkdir -- ${staging}`);
    const { secret: _secret, fingerprint: _fingerprint, ...plan } = data;
    plan.shortId ||= randomBytes(8).toString("hex");
    await write(conn, staging + "/settings.json", JSON.stringify({
      nodeId: id, run: attempt, url: "https://vvvion.space/api/vpn-agent", token, protocol: data.protocol, plan,
    }));
    await write(conn, staging + "/agent.py", agentSource);
    await write(conn, staging + "/bootstrap.py", bootstrapSource);
    await command(conn, `set -eu
exec 9>/run/lock/vvvion-connect-install.lock
flock -n 9 || { echo 'Установка Connect уже запускается' >&2; exit 1; }
${previous ? `
[ -d ${ROOT} ] && [ ! -L ${ROOT} ]
python3 - <<'CONNECT_CURRENT'
import json, sys
from pathlib import Path
data = json.loads(Path('/opt/vvvion-connect/settings.json').read_text())
if data.get('nodeId') != '${previous.id}' or (data.get('run') or data.get('nodeId')) != '${previous.run}':
    sys.exit('Состояние VPS изменилось. Повторите проверку')
CONNECT_CURRENT
! systemctl is-active --quiet ${liveUnit(previous.run)} || { echo 'Установка Connect уже выполняется' >&2; exit 1; }
systemctl stop vvvion-connect-agent.service vvvion-connect.service 2>/dev/null || :
for unit in vvvion-connect-agent.service vvvion-connect.service; do
  ! systemctl is-active --quiet "$unit" || { echo "Не удалось остановить $unit" >&2; exit 1; }
done
python3 - <<'CONNECT_PORTS'
import socket, sys
def check(family, kind, host, port, name):
    try:
        with socket.socket(family, kind) as sock: sock.bind((host,port))
    except OSError as error:
        sys.exit(f'{name} {port}: {error.strerror}')
${portChecks(plan)}
CONNECT_PORTS
if [ -f ${ROOT}/counters.json ] && [ ! -L ${ROOT}/counters.json ]; then
  install -m 600 ${ROOT}/counters.json ${staging}/counters.json
fi
mv -T -- ${ROOT} ${backup}

` : `[ ! -e ${ROOT} ] && [ ! -L ${ROOT} ] || { echo 'Каталог Connect уже занят' >&2; exit 1; }`}
mv -T -- ${staging} ${ROOT}
if ! systemd-run --unit=${liveUnit(attempt)} --collect --property=RuntimeMaxSec=3600 --property=UMask=0077 /usr/bin/python3 -u ${ROOT}/bootstrap.py; then
  mv -T -- ${ROOT} ${staging}
  ${previous ? `mv -T -- ${backup} ${ROOT}` : ":"}
  exit 1
fi`);
    if (previous) {
      await sql`update vpn_nodes set name=${data.name},protocol=${data.protocol},country=${data.country},city=${data.city},
        last_error='',load_note='Переустановка запущена' where id=${id} and uri like 'connect-pending:%'`;
    }
    return { nodeId: id };
  } catch (error) {
    await command(conn, `rm -rf -- ${staging}`).catch(() => undefined);
    if (freshId) {
      const sql = await getSql();
      await sql`update vpn_nodes set last_error='Установка не запустилась',load_note='Ошибка запуска установки' where id=${freshId} and uri like 'connect-pending:%'`;
    }
    throw error;
  } finally {
    conn.end();
  }
}

export async function installationLog(data: ConnectPlan, id: string) {
  if (!data.fingerprint || !nodeIdPattern.test(id) || !(await ownedNode(id, data.host)))
    throw Error("Не удалось подтвердить узел Connect");
  const { conn } = await session(data);
  try {
    const installed = await inspect(conn);
    if (installed?.id !== id) throw Error("Установка на VPS изменилась");
    const unit = liveUnit(installed.run);
    const raw = await command(conn, `systemctl show -p ActiveState -p Result --value ${unit} || :
printf '\n--CONNECT-LOG--\n'
journalctl -u ${unit} -n 100 --no-pager -o short-iso | tail -c 12000
journalctl -u vvvion-connect-agent.service -n 8 --no-pager -o short-iso | tail -c 1500`);
    const [state, output = ""] = raw.split("\n--CONNECT-LOG--\n");
    const ansi = new RegExp(String.fromCharCode(27) + "\\[[0-?]*[ -/]*[@-~]", "g");
    const lines = output
      .replaceAll(data.secret, "[скрыто]")
      .replaceAll(connectNodeToken(id), "[скрыто]")
      .replace(ansi, "")
      .replace(/([a-z][a-z0-9+.-]*:\/\/)[^\s/@]+@/gi, "$1[скрыто]@")
      .trim();
    const values = state.trim().split(/\s+/);
    return {
      lines,
      running: values.some((value) => ["active", "activating", "deactivating"].includes(value)),
      failed: values.includes("failed") || /Ошибка установки|Ошибка TLS|Failed with result|Main process exited.+status=[1-9]/.test(lines),
    };
  } finally {
    conn.end();
  }
}

/** Replace agent.py on a server that already runs Connect. Does not touch base.json, users or sing-box. */
export async function refreshAgent(data: ConnectPlan, nodeId: string) {
  if (!data.fingerprint || !nodeIdPattern.test(nodeId)) throw Error("Сначала подтвердите отпечаток SSH");
  const owned = await ownedNode(nodeId, data.host);
  if (!owned) throw Error("Этот адрес не совпадает с сервером в панели");
  const { conn } = await session(data);
  try {
    const installed = await inspect(conn);
    if (installed?.id !== nodeId) throw Error("На VPS другой узел Connect");
    await write(conn, `${ROOT}/agent.py.next`, agentSource);
    await command(
      conn,
      `set -eu
install -m 600 -- ${ROOT}/agent.py.next ${ROOT}/agent.py
rm -f -- ${ROOT}/agent.py.next
systemctl restart vvvion-connect-agent.service
systemctl is-active --quiet vvvion-connect-agent.service`,
    );
    const sql = await getSql();
    await sql`update vpn_nodes set load_note = 'Агент обновлён, ждём конфиг', route_error = '' where id = ${nodeId}`;
    return { ok: true };
  } finally {
    conn.end();
  }
}
