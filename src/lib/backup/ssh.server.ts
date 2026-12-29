import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { connect as openSocket, type Socket } from "node:net";
import agentSource from "../../../scripts/backup-agent.mjs?raw";
import { hostFingerprint, hostKeyMatches } from "@/lib/social/mega-host-key";
import { sshPortOk, sshUserOk } from "@/lib/social/mega-plan";
import { lookupPublic } from "@/lib/security/net-guard";
import {
  NODE_VERSION,
  appPortOk,
  evaluateProbe,
  parseProbe,
  scrub,
  scheduleTimerState,
  summarizeSchedule,
  type ScheduleState,
  type ProbeFacts,
} from "@/lib/backup/plan";
import { secretValues } from "@/lib/backup/jobs.server";

const require = createRequire(import.meta.url);

type Conn = {
  on: (event: string, cb: (err?: Error) => void) => void;
  connect: (options: Record<string, unknown>) => void;
  exec: (command: string, cb: (err: Error | null, stream: ExecStream) => void) => void;
  sftp: (cb: (err: Error | null, sftp: { writeFile: (path: string, data: Buffer, cb: (err: Error | null) => void) => void }) => void) => void;
  end: () => void;
  forwardIn: (host: string, port: number, cb: (err: Error | null | undefined, port: number) => void) => void;
};
type Incoming = (info: { destPort: number }, accept: () => Socket, reject: () => void) => void;

type ExecStream = {
  on: (event: string, cb: (chunk: Buffer | number) => void) => void;
  stderr: { on: (event: string, cb: (chunk: Buffer) => void) => void };
};

export type BackupTarget = {
  host: string;
  port: number;
  username: string;
  secret: string;
  hostKey?: string;
  appPort: number;
};

export const UNIT = `[Unit]
Description=VVVion site migrate
After=network-online.target
Wants=network-online.target
StartLimitIntervalSec=0
[Service]
Type=simple
UMask=0077
WorkingDirectory=/opt/vvvion/.migrate
ExecStart=/opt/vvvion/node/bin/node /opt/vvvion/.migrate/agent.mjs run
Restart=on-failure
RestartSec=20
[Install]
WantedBy=multi-user.target
`;

export const BOOTSTRAP = `#!/bin/sh
set -eu
ver=${NODE_VERSION}
if [ "$(/opt/vvvion/node/bin/node -v 2>/dev/null || true)" = "v$ver" ]; then exit 0; fi
if ! command -v curl >/dev/null || ! command -v xz >/dev/null || ! command -v tar >/dev/null; then
  export DEBIAN_FRONTEND=noninteractive
  apt-get update >/dev/null
  apt-get install -y --no-install-recommends curl ca-certificates tar xz-utils >/dev/null
fi
case "$(uname -m)" in
  x86_64) nodearch=linux-x64 ;;
  aarch64) nodearch=linux-arm64 ;;
  *) echo unsupported-arch >&2; exit 1 ;;
esac
name=node-v$ver-$nodearch.tar.xz
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
for base in https://nodejs.org/dist https://npmmirror.com/mirrors/node; do
  curl -fsSL --proto '=https' --max-time 180 "$base/v$ver/$name" -o "$work/$name" || continue
  curl -fsSL --proto '=https' --max-time 30 "$base/v$ver/SHASUMS256.txt" -o "$work/sums" || continue
  (cd "$work" && grep "  $name$" sums | sha256sum -c - >/dev/null) || continue
  rm -rf /opt/vvvion/node
  mkdir -p /opt/vvvion/node
  tar -xJf "$work/$name" -C /opt/vvvion/node --strip-components=1
  exit 0
done
echo "Node.js не скачался" >&2
exit 1
`;

function keyMaterial(secret: string): boolean {
  return /BEGIN [A-Z0-9 ]*PRIVATE KEY/.test(secret);
}

function explain(error: unknown, secret: string): Error {
  const raw = error instanceof Error ? error.message : "SSH не открылся";
  const text = scrub(raw, [secret]);
  if (/host key|fingerprint|verification failed/i.test(text)) return new Error("Отпечаток сервера не совпал");
  if (/authentication|auth fail|all configured/i.test(text)) return new Error("Логин или пароль не подошли");
  if (/timed out|timeout/i.test(text)) return new Error("Сервер не ответил по SSH");
  if (/ECONNREFUSED/i.test(text)) return new Error("Порт SSH закрыт");
  if (/ENOTFOUND|EAI_AGAIN|EHOSTUNREACH/i.test(text)) return new Error("Сервер по этому адресу не находится");
  if (text.includes("no-systemd")) return new Error("На сервере нет systemd");
  return new Error(text.slice(0, 180) || "SSH не открылся");
}

async function client(): Promise<Conn> {
  const mod = require("ssh2") as { Client?: new () => Conn };
  if (!mod.Client) throw new Error("SSH-клиент не собрался");
  return new mod.Client();
}

function connect(conn: Conn, target: BackupTarget): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      conn.end();
      reject(new Error("Сервер не ответил по SSH"));
    }, 20_000);
    conn.on("ready", () => {
      clearTimeout(timer);
      resolve();
    });
    conn.on("error", (error) => {
      clearTimeout(timer);
      reject(error ?? new Error("SSH не открылся"));
    });
    const key = keyMaterial(target.secret);
    conn.connect({
      host: target.host,
      port: target.port,
      username: target.username,
      password: key ? undefined : target.secret,
      privateKey: key ? target.secret : undefined,
      readyTimeout: 15_000,
      keepaliveInterval: 15_000,
      keepaliveCountMax: 8,
      hostVerifier: (seen: Buffer) => Boolean(target.hostKey) && hostKeyMatches(target.hostKey || "", seen),
    });
  });
}

export function peekBackupKey(target: BackupTarget): Promise<string> {
  return new Promise((resolve, reject) => {
    void client().then((conn) => {
      const timer = setTimeout(() => {
        conn.end();
        reject(new Error("Сервер не ответил по SSH"));
      }, 12_000);
      let done = false;
      conn.on("error", (error) => {
        if (!done) {
          clearTimeout(timer);
          reject(error ?? new Error("SSH не открылся"));
        }
      });
      conn.connect({
        host: target.host,
        port: target.port,
        username: target.username,
        password: "probe",
        readyTimeout: 10_000,
        hostVerifier: (seen: Buffer) => {
          if (done) return false;
          done = true;
          clearTimeout(timer);
          resolve(hostFingerprint(seen));
          conn.end();
          return false;
        },
      });
    }).catch(reject);
  });
}

function exec(conn: Conn, command: string): Promise<{ code: number; out: string; err: string }> {
  return new Promise((resolve, reject) => {
    conn.exec(command, (error, stream) => {
      if (error || !stream) {
        reject(error ?? new Error("Команда не запустилась"));
        return;
      }
      let out = "";
      let err = "";
      stream.on("data", (chunk) => {
        if (typeof chunk !== "number") out += chunk.toString("utf8");
      });
      stream.stderr.on("data", (chunk) => {
        err += chunk.toString("utf8");
      });
      stream.on("close", (code) => resolve({ code: typeof code === "number" ? code : 1, out, err }));
    });
  });
}

const quote = (text: string) => `'${text.replaceAll("'", "'\\''")}'`;

/** Everything on the server is done by root: directly, or through sudo without a password. */
function asRoot(conn: Conn, target: BackupTarget, command: string) {
  return exec(conn, target.username === "root" ? command : `sudo -n sh -c ${quote(command)}`);
}

/** Files go to a folder that only this SSH user can open, and from there root puts them in place with the right mode. */
async function putFiles(conn: Conn, target: BackupTarget, files: { path: string; text: string; mode: string }[]) {
  const dir = `/tmp/.vvvion-${randomBytes(12).toString("hex")}`;
  if ((await exec(conn, `mkdir -m 700 ${dir}`)).code !== 0) throw new Error("Каталог на сервере не создался");
  try {
    for (const [index, file] of files.entries()) await writeFile(conn, `${dir}/${index}`, Buffer.from(file.text, "utf8"));
    const ran = await asRoot(conn, target, files.map((file, index) => `install -D -o root -g root -m ${file.mode} ${dir}/${index} ${file.path}`).join(" && "));
    if (ran.code !== 0) throw new Error(ran.err || "Файлы на сервер не записались");
  } finally {
    await exec(conn, `rm -rf ${dir}`).catch(() => undefined);
  }
}

/** The kernel tells containers and their host apart from any other machine: the live site must never move onto itself or wipe itself. */
async function guardSelf(conn: Conn) {
  const own = (await readFile("/proc/sys/kernel/random/boot_id", "utf8").catch(() => "")).trim();
  const there = (await exec(conn, "cat /proc/sys/kernel/random/boot_id")).out.trim();
  if (own && own === there) throw new Error("Это сервер, на котором сейчас работает сайт. Укажите другой");
}

function writeFile(conn: Conn, path: string, data: Buffer): Promise<void> {
  return new Promise((resolve, reject) => {
    conn.sftp((error, sftp) => {
      if (error || !sftp) {
        reject(error ?? new Error("Файл не записался"));
        return;
      }
      sftp.writeFile(path, data, (writeError) => (writeError ? reject(writeError) : resolve()));
    });
  });
}

function probeScript(appPort: number, db: { host: string; port: number } | null): string {
  const hosts = ["github.com", "codeload.github.com", "nodejs.org", "registry.npmjs.org", "registry.npmmirror.com", "registry-1.docker.io", "get.docker.com"];
  const reach = hosts.map((host) => `if curl -sS -o /dev/null --max-time 8 https://${host}; then echo reach_${host}=1; else echo reach_${host}=0; fi`).join("\n");
  const reachDb = db ? `if timeout 8 bash -c 'echo >/dev/tcp/${db.host}/${db.port}' 2>/dev/null; then echo reach_db=1; else echo reach_db=0; fi` : "";
  return `set +e
. /etc/os-release
echo os=$ID
echo version=$VERSION_ID
echo arch=$(uname -m)
if [ "$(id -u)" = 0 ]; then echo root=1; else echo root=0; fi
echo sudo=1
command -v systemctl >/dev/null && echo systemd=1 || echo systemd=0
echo disk=$(df -B1 /var/lib 2>/dev/null | awk 'NR==2{print $4}')
echo mem=$(awk '/MemTotal/{print $2*1024}' /proc/meminfo)
echo swap=$(awk '/SwapTotal/{print $2*1024}' /proc/meminfo)
echo cores=$(nproc)
if ss -ltn | awk '{print $4}' | grep -q ':${appPort}$'; then echo port=1; else echo port=0; fi
if [ -f /opt/vvvion/.migrate/job.json ] && docker ps --format '{{.Names}} {{.Ports}}' 2>/dev/null | grep '^src-app' | grep -q ':${appPort}->'; then echo mine=1; else echo mine=0; fi
docker version --format '{{.Server.Version}}' 2>/dev/null | awk 'NR==1{print "docker="$0}'
if [ -d /opt/vvvion/src ] || docker ps -a --format '{{.Names}}' | grep -q vvvion; then echo exists=1; else echo exists=0; fi
${reach}
${reachDb}
`;
}

export async function probeServer(target: BackupTarget, needBytes: number, overwrite: boolean, db: { host: string; port: number } | null = null): Promise<{ needConfirm?: boolean; fingerprint?: string; checks: { key: string; level: "ok" | "warn" | "fail"; text: string }[]; canStart: boolean }> {
  await guardTarget(target);
  if (!target.hostKey) {
    const fingerprint = await peekBackupKey(target);
    return { needConfirm: true, fingerprint, checks: [], canStart: false };
  }
  const conn = await client();
  try {
    await connect(conn, target);
    await guardSelf(conn);
    const systemd = await exec(conn, "command -v systemctl || true");
    if (!systemd.out.includes("systemctl")) throw new Error("no-systemd");
    const ran = await asRoot(conn, target, probeScript(target.appPort, db && /^[a-z0-9.-]+$/i.test(db.host) ? db : null));
    if (!ran.out.includes("os=")) throw new Error("Нужен root или sudo без пароля");
    const facts: ProbeFacts = parseProbe(ran.out);
    return evaluateProbe(facts, needBytes, overwrite);
  } catch (error) {
    throw explain(error, target.secret);
  } finally {
    conn.end();
  }
}

/**
 * Puts the mover on the server and starts it. While the database is being copied this process also keeps an SSH channel open:
 * the server sees the source database on its own loopback even if the database is closed for it from outside.
 */
export async function launchAgent(target: BackupTarget, files: { job: Record<string, unknown>; envText: string }, source: { host: string; port: number } | null, busy: () => Promise<boolean>): Promise<void> {
  await guardTarget(target);
  if (!target.hostKey) throw new Error("Отпечаток сервера не подтверждён");
  const conn = await client();
  let kept = false;
  try {
    await connect(conn, target);
    await guardSelf(conn);
    const systemd = await exec(conn, "command -v systemctl || true");
    if (!systemd.out.includes("systemctl")) throw new Error("no-systemd");
    const tunnelPort = source ? await openChannel(conn, source) : 0;
    const ready = await asRoot(conn, target, "systemctl stop vvvion-migrate 2>/dev/null; mkdir -p /opt/vvvion/.migrate /opt/vvvion/backup && chmod 700 /opt/vvvion/.migrate /opt/vvvion/backup");
    if (ready.code !== 0) throw new Error("Каталог на сервере не создался");
    await putFiles(conn, target, [
      { path: "/opt/vvvion/.migrate/agent.mjs", text: agentSource, mode: "600" },
      { path: "/opt/vvvion/.migrate/job.json", text: JSON.stringify({ ...files.job, tunnelPort }), mode: "600" },
      { path: "/opt/vvvion/.migrate/.env", text: files.envText, mode: "600" },
      { path: "/opt/vvvion/.migrate/bootstrap.sh", text: BOOTSTRAP, mode: "700" },
      { path: "/etc/systemd/system/vvvion-migrate.service", text: UNIT, mode: "644" },
    ]);
    const started = await asRoot(conn, target, "sh /opt/vvvion/.migrate/bootstrap.sh && systemctl daemon-reload && systemctl enable vvvion-migrate && systemctl restart vvvion-migrate");
    if (started.code !== 0) throw new Error(started.err.trim().split("\n").at(-1) || "Служба не запустилась");
    if (tunnelPort) {
      kept = true;
      void holdChannel(conn, busy);
    }
  } catch (error) {
    throw explain(error, target.secret);
  } finally {
    if (!kept) conn.end();
  }
}

/** Port on the server's loopback that leads to the database through this process; 0 if its SSH does not allow forwarding. */
function openChannel(conn: Conn, source: { host: string; port: number }): Promise<number> {
  const live = conn as unknown as { on: (event: "tcp connection", cb: Incoming) => void };
  live.on("tcp connection", (_info, accept) => {
    const near = accept();
    const far = openSocket({ host: source.host, port: source.port });
    near.on("error", () => far.destroy());
    far.on("error", () => near.end());
    near.on("close", () => far.destroy());
    near.pipe(far).pipe(near);
  });
  return new Promise((resolve) => conn.forwardIn("127.0.0.1", 0, (error, port) => resolve(error ? 0 : port)));
}

async function holdChannel(conn: Conn, busy: () => Promise<boolean>) {
  let open = true;
  conn.on("error", () => { open = false; });
  conn.on("close", () => { open = false; });
  const until = Date.now() + 12 * 3600_000;
  while (open && Date.now() < until && (await busy().catch(() => true))) await new Promise((resolve) => setTimeout(resolve, 20_000));
  conn.end();
}

export async function serviceStatus(target: BackupTarget): Promise<string> {
  await guardTarget(target);
  if (!target.hostKey) throw new Error("Отпечаток сервера не подтверждён");
  const conn = await client();
  try {
    await connect(conn, target);
    const ran = await asRoot(conn, target, "systemctl is-active vvvion-migrate || true; journalctl -u vvvion-migrate -n 30 --no-pager || true");
    return scrub(`${ran.out}\n${ran.err}`, [target.secret, ...secretValues()]).slice(0, 2000);
  } catch (error) {
    throw explain(error, target.secret);
  } finally {
    conn.end();
  }
}

export async function wipeServer(target: BackupTarget): Promise<void> {
  await guardTarget(target);
  if (!target.hostKey) throw new Error("Отпечаток сервера не подтверждён");
  const conn = await client();
  try {
    await connect(conn, target);
    await guardSelf(conn);
    // Only a server that this section has set up: a site installed by hand has no such mark.
    const marked = await asRoot(conn, target, "test -f /opt/vvvion/.migrate/agent.mjs");
    if (marked.code !== 0) throw new Error("На этом сервере нет копии, сделанной отсюда. Удалять нечего");
    const ran = await asRoot(conn, target, "docker rm -f vvvion-caddy >/dev/null 2>&1; docker volume rm vvvion_caddy >/dev/null 2>&1; systemctl disable --now vvvion-migrate vvvion-cron-push.timer vvvion-cron-pay.timer 2>/dev/null; if [ -f /opt/vvvion/src/docker-compose.yml ]; then cd /opt/vvvion/src && docker compose down -v --rmi local || exit 1; fi; cd /; rm -rf /opt/vvvion /var/lib/vvvion-mirror /etc/systemd/system/vvvion-migrate.service /etc/systemd/system/vvvion-cron-push.* /etc/systemd/system/vvvion-cron-pay.*; systemctl daemon-reload; test ! -e /opt/vvvion");
    if (ran.code !== 0) throw new Error("Сервер не очистился");
  } catch (error) {
    throw explain(error, target.secret);
  } finally {
    conn.end();
  }
}

async function scheduleState(conn: Conn): Promise<ScheduleState> {
  async function timerStatus(unit: "vvvion-cron-push.timer" | "vvvion-cron-pay.timer") {
    const ran = await exec(conn, `systemctl show -p LoadState -p ActiveState -p UnitFileState ${unit}`);
    return scheduleTimerState(ran.out, ran.code);
  }
  const push = await timerStatus("vvvion-cron-push.timer");
  const pay = await timerStatus("vvvion-cron-pay.timer");
  return summarizeSchedule(push, pay);
}

export async function checkSchedule(target: BackupTarget): Promise<ScheduleState> {
  await guardTarget(target);
  if (!target.hostKey) throw new Error("Отпечаток сервера не подтверждён");
  const conn = await client();
  try {
    await connect(conn, target);
    return await scheduleState(conn);
  } catch (error) {
    throw explain(error, target.secret);
  } finally {
    conn.end();
  }
}

export async function setSchedule(target: BackupTarget, enabled: boolean, secret: string): Promise<ScheduleState> {
  await guardTarget(target);
  if (!target.hostKey) throw new Error("Отпечаток сервера не подтверждён");
  if (enabled && secret.trim().length < 8) throw new Error("Секрет расписания на сайте не задан");
  const conn = await client();
  const timer = (name: string, hour: string) => `[Unit]
Description=VVVion ${name}
[Timer]
OnCalendar=*-*-* ${hour}:00:00
Persistent=true
[Install]
WantedBy=timers.target
`;
  const service = (path: string) => `[Unit]
Description=VVVion local cron
[Service]
Type=oneshot
EnvironmentFile=/opt/vvvion/.migrate/cron.env
ExecStart=/opt/vvvion/node/bin/node -e "fetch('http://127.0.0.1:${target.appPort}${path}',{headers:{authorization:'Bearer '+process.env.CRON_SECRET}}).then((res)=>process.exit(res.ok?0:1)).catch(()=>process.exit(1))"
`;
  try {
    await connect(conn, target);
    if (!enabled) {
      await asRoot(conn, target, "systemctl disable --now vvvion-cron-push.timer vvvion-cron-pay.timer || true; rm -f /etc/systemd/system/vvvion-cron-push.timer /etc/systemd/system/vvvion-cron-pay.timer /etc/systemd/system/vvvion-cron-push.service /etc/systemd/system/vvvion-cron-pay.service /opt/vvvion/.migrate/cron.env; systemctl daemon-reload || true");
      return await scheduleState(conn);
    }
    await guardSelf(conn);
    await putFiles(conn, target, [
      { path: "/opt/vvvion/.migrate/cron.env", text: `CRON_SECRET=${secret}
`, mode: "600" },
      { path: "/etc/systemd/system/vvvion-cron-push.timer", text: timer("push", "03"), mode: "644" },
      { path: "/etc/systemd/system/vvvion-cron-push.service", text: service("/api/push/cron"), mode: "644" },
      { path: "/etc/systemd/system/vvvion-cron-pay.timer", text: timer("pay", "04"), mode: "644" },
      { path: "/etc/systemd/system/vvvion-cron-pay.service", text: service("/api/cron/cryptopay-reconcile"), mode: "644" },
    ]);
    const ran = await asRoot(conn, target, "systemctl daemon-reload && systemctl enable --now vvvion-cron-push.timer vvvion-cron-pay.timer");
    if (ran.code !== 0) throw new Error("Расписание не включилось");
    return await scheduleState(conn);
  } catch (error) {
    throw new Error(scrub(explain(error, target.secret).message, [secret]));
  } finally {
    conn.end();
  }
}

async function guardTarget(target: BackupTarget): Promise<void> {
  if (!sshUserOk(target.username) || !sshPortOk(target.port) || !appPortOk(target.appPort, target.port)) throw new Error("Данные сервера не подходят");
  await lookupPublic(target.host);
}

