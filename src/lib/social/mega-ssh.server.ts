import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { AGENT_SOURCE, AGENT_VERSION } from "@/lib/social/mega-agent-source";
import { diskNameOk } from "@/lib/social/mega-plan";
import { finalizeInstall, installShell } from "@/lib/social/mega-install";
import { certificateInfo, type MegaTls } from "@/lib/social/mega-tls.server";
import { lookupPublic } from "@/lib/security/net-guard";
import { hostFingerprint, hostKeyMatches } from "@/lib/social/mega-host-key";

const require = createRequire(import.meta.url);

type Conn = {
  on: (event: string, cb: (err?: Error) => void) => void;
  connect: (options: {
    host: string;
    port: number;
    username: string;
    password?: string;
    privateKey?: string;
    readyTimeout: number;
    hostVerifier: (key: Buffer) => boolean;
  }) => void;
  exec: (command: string, cb: (err: Error | null, stream: ExecStream) => void) => void;
  sftp: (cb: (err: Error | null, sftp: { writeFile: (path: string, data: Buffer, cb: (err: Error | null) => void) => void }) => void) => void;
  end: () => void;
};

type ExecStream = {
  on: (event: string, cb: (chunk: Buffer | number) => void) => void;
  stderr: { on: (event: string, cb: (chunk: Buffer) => void) => void };
};

export type SshTarget = {
  host: string;
  port: number;
  username: string;
  password: string;
  hostKey?: string;
  disk: string;
  agentPort: number;
  token: string;
};

function keyMaterial(secret: string): boolean {
  return /BEGIN [A-Z0-9 ]*PRIVATE KEY/.test(secret);
}

function scrub(text: string, token: string): string {
  return text.replaceAll(token, "…").replace(/\s+/g, " ").trim().slice(0, 180);
}

function explain(error: unknown, token: string): Error {
  const raw = error instanceof Error ? error.message : "SSH не открылся";
  const text = scrub(raw, token);
  if (/host key|fingerprint|verification failed/i.test(text)) return new Error("Отпечаток сервера не совпал. Подключение остановлено");
  if (/authentication|auth fail|all configured/i.test(text)) return new Error("Логин или пароль не подошли");
  if (/timed out|timeout/i.test(text)) return new Error("Сервер не ответил по SSH");
  if (/ECONNREFUSED/i.test(text)) return new Error("Порт SSH закрыт");
  if (/ENOTFOUND|EAI_AGAIN|EHOSTUNREACH/i.test(text)) return new Error("Сервер по этому адресу не находится");
  if (/cannot find module/i.test(text) && /ssh2/i.test(text)) return new Error("Клиент связи с сервером не попал в сборку");
  if (text.includes("no-python")) return new Error("На сервере нет python3");
  if (text.includes("no-systemd")) return new Error("На сервере нет systemd, скрипт некуда поставить");
  return new Error(text || "SSH не открылся");
}

async function client(): Promise<Conn> {
  const mod = require("ssh2") as { Client?: new () => Conn };
  const Client = mod.Client;
  if (!Client) throw new Error("SSH-клиент не собрался");
  return new Client();
}

function connect(conn: Conn, target: SshTarget): Promise<void> {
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
    const key = keyMaterial(target.password);
    conn.connect({
      host: target.host,
      port: target.port,
      username: target.username,
      password: key ? undefined : target.password,
      privateKey: key ? target.password : undefined,
      readyTimeout: 15_000,
      hostVerifier: (seen) => Boolean(target.hostKey) && hostKeyMatches(target.hostKey || "", seen),
    });
  });
}

export function peekHostKey(target: SshTarget): Promise<string> {
  return new Promise((resolve, reject) => {
    void client().then((conn) => {
      const timer = setTimeout(() => {
        conn.end();
        reject(new Error("Сервер не ответил по SSH"));
      }, 12_000);
      let done = false;
      conn.on("error", (error) => {
        if (done) return;
        clearTimeout(timer);
        reject(error ?? new Error("SSH не открылся"));
      });
      conn.connect({
        host: target.host,
        port: target.port,
        username: target.username,
        password: "probe",
        readyTimeout: 10_000,
        hostVerifier: (seen) => {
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
      stream.on("close", (code) => {
        resolve({ code: typeof code === "number" ? code : 1, out, err });
      });
    });
  });
}

function writeFile(conn: Conn, path: string, data: Buffer): Promise<void> {
  return new Promise((resolve, reject) => {
    conn.sftp((error, sftp) => {
      if (error || !sftp) {
        reject(error ?? new Error("Файлы на сервер не легли"));
        return;
      }
      sftp.writeFile(path, data, (writeError) => (writeError ? reject(writeError) : resolve()));
    });
  });
}

export async function installAgent(
  target: SshTarget,
  options: { domain: string | null; floor: number; replace: boolean },
  commit: (info: MegaTls & { expires: string; detail: string }) => Promise<void>,
): Promise<void> {
  if (!diskNameOk(target.disk)) throw new Error("Диск собран неверно");
  const [ip] = await lookupPublic(target.host);
  if (!ip || ip.includes(":")) throw new Error("Нужен публичный IPv4 сервера");
  const transport = { ...target, host: ip };
  if (!target.hostKey) {
    const fingerprint = await peekHostKey(transport);
    throw new Error(`Подтвердите отпечаток SSH ${fingerprint}`);
  }
  const conn = await client();
  const stage = randomBytes(16).toString("hex");
  let installed = false;
  try {
    await connect(conn, transport);
    const found = await exec(conn, "command -v python3; command -v systemctl; command -v openssl; command -v flock");
    const lines = found.out.split("\n").map((line) => line.trim()).filter(Boolean);
    const python = lines.find((line) => line.endsWith("/python3"));
    if (!python) throw new Error("no-python");
    if (!lines.some((line) => line.endsWith("/systemctl"))) throw new Error("no-systemd");
    if (!lines.some((line) => line.endsWith("/openssl")) || !lines.some((line) => line.endsWith("/flock"))) {
      throw new Error("Для агента требуются openssl и flock");
    }
    const path = `/opt/vvvion-mega/.tls-${stage}`;
    if (!options.replace) {
      const existing = await exec(conn, "test ! -e /opt/vvvion-mega/agent.py");
      if (existing.code !== 0) throw new Error("Агент уже установлен. Подтвердите обновление в панели.");
    }
    const ready = await exec(conn, `umask 077 && mkdir -p ${path}`);
    if (ready.code !== 0) throw new Error("Каталог агента не создан");
    await writeFile(conn, `${path}/new-agent`, Buffer.from(AGENT_SOURCE, "utf8"));
    const shell = installShell({
      disk: target.disk, port: target.agentPort, token: target.token, python,
      host: target.host, ip, domain: options.domain, floor: options.floor, stage,
    });
    const started = await exec(conn, shell);
    if (started.code !== 0) {
      if (started.out.includes("install-busy")) throw new Error("На узле уже идёт обновление");
      throw new Error("Агент не прошёл локальную проверку HTTPS. Предыдущая версия восстановлена");
    }
    installed = true;
    const tlsMode = started.out.includes("MEGA_MODE=letsencrypt") ? "letsencrypt" : "pinned";
    const pem = /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/.exec(started.out)?.[0];
    if (!pem) throw new Error("Узел не вернул сертификат");
    const { expires, fingerprint } = certificateInfo(pem);
    const reason = /^MEGA_DETAIL=(\w+)$/m.exec(started.out)?.[1];
    const details: Record<string, string> = {
      port80: "Порт 80 занят или закрыт",
      dns: "Центр сертификации не подтвердил DNS или вход на порт 80",
      rate: "Достигнут лимит Let’s Encrypt",
      acme: "Certbot не смог выпустить сертификат",
    };
    await commit({
      tlsMode, agentVersion: AGENT_VERSION, domain: tlsMode === "letsencrypt" ? options.domain : null,
      certPem: tlsMode === "pinned" ? pem : null, fingerprint, expires,
      detail: details[reason ?? ""] || "",
    });
    installed = false;
    await exec(conn, finalizeInstall(stage, false)).catch(() => undefined);
  } catch (error) {
    if (installed) {
      const restored = await exec(conn, finalizeInstall(stage, true)).catch(() => null);
      if (restored?.code !== 0) throw new Error("Агент не подтверждён, автоматический откат не завершился");
    }
    const message = error instanceof Error && target.password ? error.message.replaceAll(target.password, "…") : error;
    throw explain(typeof message === "string" ? new Error(message) : message, target.token);
  } finally {
    await conn.end();
  }
}
