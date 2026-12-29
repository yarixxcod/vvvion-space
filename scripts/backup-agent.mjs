/**
 * The mover: runs as root on the new server (systemd unit vvvion-migrate) and brings a copy of the site up there.
 * One file without packages: the site puts it on the server over SSH. See docs/backup.md.
 */
import { createDecipheriv, createHash, randomBytes, X509Certificate } from "node:crypto";
import { spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import { appendFile, mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { cpus } from "node:os";
import { dirname } from "node:path";
import { pipeline } from "node:stream/promises";
import { checkServerIdentity } from "node:tls";
import { pathToFileURL } from "node:url";

export const STEPS = ["preflight", "system", "code", "config", "build", "database", "mega", "start", "verify", "https"];
const READY = "ghcr.io/yarixxcod/vvvion-web";
export const ROOT = "/opt/vvvion";
export const MIRROR = "/var/lib/vvvion-mirror";
const WORK = `${ROOT}/.migrate`;
const SRC = `${ROOT}/src`;
const DUMPS = `${ROOT}/backup`;
const REPO = "https://github.com/yarixxcod/vvvion-space";
const GIB = 1024 ** 3;

// ---------- small helpers ----------

export const megaKey = (userId) => createHash("sha256").update(String(userId)).digest("hex").slice(0, 32);
export const blobPath = (nodeId, userId, fileId) => `${nodeId}/${megaKey(userId)}/${fileId}`;

export function scrub(text, secrets) {
  let out = String(text ?? "");
  out = out.replace(/\/\/([^/\s:@]+):([^/\s@]+)@/g, "//$1:***@");
  out = out.replace(/authorization\s*[:=]\s*bearer\s+\S+/gi, "Authorization: Bearer ***");
  out = out.replace(/\bBearer\s+\S+/gi, "Bearer ***");
  const list = [...new Set((secrets || []).map((item) => String(item).trim()).filter((item) => item.length >= 8))];
  list.sort((a, b) => b.length - a.length);
  for (const secret of list) out = out.split(secret).join("***");
  return out.slice(0, 300);
}

export function parseEnv(text) {
  const env = {};
  for (const line of String(text || "").split("\n")) {
    const index = line.indexOf("=");
    if (index <= 0) continue;
    let value = line.slice(index + 1);
    if (value.startsWith('"')) {
      try { value = JSON.parse(value); } catch { /* keep the text as it is */ }
    }
    env[line.slice(0, index)] = value;
  }
  return env;
}

export function postgresMajor(versionNum) {
  const num = Number(versionNum);
  return Number.isFinite(num) && num >= 10000 ? String(Math.floor(num / 10000)) : "";
}

const lastLine = (text) => String(text || "").trim().split("\n").filter(Boolean).at(-1) || "";
const percentOf = (part, whole) => (whole > 0 ? Math.max(0, Math.min(99, Math.round((part / whole) * 100))) : 0);
const table = (name) => `"${String(name).replaceAll('"', '""')}"`;

/**
 * How libpq reaches the source. The password travels only in the environment of a process, never in its arguments.
 * `sslmode=require` of node-postgres checks the certificate, so here it means verify-full with the system CA list.
 */
export function sourceEnv(raw, tunnelPort = 0) {
  let url;
  try { url = new URL(String(raw || "")); } catch { return null; }
  if (!/^postgres(ql)?:$/.test(url.protocol) || !url.hostname) return null;
  const asked = url.searchParams.get("sslmode") || "";
  const checked = ["require", "verify-ca", "verify-full"].includes(asked);
  const mode = asked === "disable" ? "disable" : asked === "no-verify" ? "require" : checked ? (tunnelPort ? "require" : "verify-full") : "prefer";
  const env = {
    PGHOST: tunnelPort ? "127.0.0.1" : url.hostname.replace(/^\[|\]$/g, ""),
    PGPORT: String(tunnelPort || url.port || 5432),
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: decodeURIComponent(url.pathname.replace(/^\//, "")) || decodeURIComponent(url.username),
    PGSSLMODE: mode,
    PGCONNECT_TIMEOUT: "15",
    PGAPPNAME: "vvvion-migrate",
  };
  if (mode === "verify-full") env.PGSSLROOTCERT = "/ca.crt";
  return env;
}

/** A one-off container with the PostgreSQL tools. Only names of variables are in the arguments. */
export function pgTool(image, env, command, mount = false) {
  return ["run", "--rm", "--network", "host",
    ...Object.keys(env).flatMap((name) => ["-e", name]),
    ...(env.PGSSLROOTCERT ? ["-v", "/etc/ssl/certs/ca-certificates.crt:/ca.crt:ro"] : []),
    ...(mount ? ["-v", `${DUMPS}:/backup`] : []),
    image, ...command];
}

/** Rows per table, in one statement and so in one snapshot. */
export function countsSql(names) {
  return `select json_build_object(${names.slice(0, 50).map((name) => `'${name.replaceAll("'", "''")}', (select count(*) from public.${table(name)})`).join(", ")})`;
}
export const TABLES_SQL = "select coalesce(json_agg(relname order by relname), '[]') from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') and not relispartition";

/**
 * The source keeps living while it is copied, so a few new rows are fine.
 * A missing table, an emptied one or a real loss is not.
 */
export function compareCounts(source, copy) {
  const rows = Object.entries(source || {}).map(([key, value]) => {
    const a = Number(value || 0);
    const missing = copy?.[key] === undefined;
    const b = Number(copy?.[key] || 0);
    const diff = Math.abs(a - b);
    const level = missing ? "fail" : diff === 0 ? "ok" : (a > 0 && b === 0 && a > 20) || diff > Math.max(20, Math.ceil(a * 0.01)) ? "fail" : "warn";
    return { key, source: a, copy: b, diff, level };
  });
  const order = { fail: 0, warn: 1, ok: 2 };
  rows.sort((x, y) => order[x.level] - order[y.level] || y.source - x.source);
  return { rows, failed: rows.some((row) => row.level === "fail") || !rows.length };
}

/** The list of a dump without extensions that this server does not have (a managed database adds its own). */
export function restoreList(list, available) {
  const have = new Set(available);
  const dropped = [];
  const lines = String(list || "").split("\n").filter((line) => {
    const name = /^\d+; \d+ \d+ (?:EXTENSION - |COMMENT - EXTENSION )("?)([\w-]+)\1/.exec(line)?.[2];
    if (!name || have.has(name)) return true;
    if (!dropped.includes(name)) dropped.push(name);
    return false;
  });
  return { text: lines.join("\n"), dropped };
}

/** Words for docker compose: the plain variables and an override that passes every setting to the container as it is. */
export function composeFiles(env, extra = {}) {
  const plain = { POSTGRES_PASSWORD: env.POSTGRES_PASSWORD, APP_PORT: env.APP_PORT, BETTER_AUTH_URL: env.BETTER_AUTH_URL, BETTER_AUTH_TRUSTED_ORIGINS: env.BETTER_AUTH_TRUSTED_ORIGINS, ...extra.vars };
  const skip = new Set(["POSTGRES_PASSWORD", "APP_PORT", "POSTGRES_MAJOR", "PG_VOLUME_PATH", "BACKUP_SOURCE_DATABASE_URL", "BACKUP_GITHUB_TOKEN"]);
  const environment = Object.fromEntries(Object.entries(env).filter(([name]) => !skip.has(name)).map(([name, value]) => [name, String(value).replaceAll("$", "$$$$")]));
  const app = { environment, ...(extra.image ? { image: extra.image } : {}), ...(extra.commit ? { build: { context: ".", args: { VVVION_BUILD_SHA: extra.commit } } } : {}) };
  return {
    env: Object.entries(plain).filter(([, value]) => value).map(([name, value]) => `${name}=${value}`).join("\n") + "\n",
    override: JSON.stringify({ services: { app, db: { volumes: [`${DUMPS}:/backup:ro`] } } }, null, 1),
  };
}

export function enabledSteps(options = {}) {
  return STEPS.filter((key) => {
    if (key === "code" || key === "build") return options.code !== false;
    if (key === "database") return options.database !== false;
    if (key === "mega") return options.mega === true;
    if (key === "https") return options.https === true;
    return true;
  });
}

export function openSeal(payload, secret) {
  const raw = Buffer.from(String(payload || ""), "base64");
  if (raw.length < 29) throw new Error("seal");
  const key = createHash("sha256").update(String(secret || "vvvion-mega-local")).digest();
  const decipher = createDecipheriv("aes-256-gcm", key, raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
}

export function blankState(job) {
  return { job: job.id, steps: Object.fromEntries(enabledSteps(job.options).map((key) => [key, { status: "pending", percent: 0, detail: "" }])), seq: 0, paused: false, canceled: false };
}

// ---------- the steps ----------

class StepError extends Error {}
const stop = (text, run) => { throw new StepError(run ? `${text}: ${lastLine(run.err) || lastLine(run.out) || `код ${run.code}`}` : text); };
const compose = (ctx, args, opts = {}) => ctx.sh("docker", ["compose", ...args], { cwd: SRC, ...opts });
/** SQL inside the new server's own database container, over its local socket. */
const psql = (ctx, sql, db = "postgres") => compose(ctx, ["exec", "-T", "db", "psql", "-v", "ON_ERROR_STOP=1", "-U", "vvvion", "-d", db, "-qtA"], { input: sql });

async function preflight(ctx, mark) {
  if (ctx.facts.mem < 2 * GIB && ctx.facts.swap < GIB) {
    const made = await ctx.sh("sh", ["-c", "test -e /swapfile || { fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile; } && { swapon /swapfile 2>/dev/null || swapon --show=NAME --noheadings | grep -q '^/swapfile$'; } && { grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab; }"]);
    if (made.code !== 0) ctx.note("warn", "Файл подкачки не создался, сборке может не хватить памяти");
    else mark(60, "Создан файл подкачки 2 ГБ");
  }
  return "Место и память проверены";
}

async function system(ctx, mark) {
  const missing = await ctx.sh("sh", ["-c", "command -v git && command -v curl && test -s /etc/ssl/certs/ca-certificates.crt"]);
  if (missing.code !== 0) {
    await ctx.sh("apt-get", ["update"]);
    const got = await ctx.sh("apt-get", ["install", "-y", "--no-install-recommends", "git", "curl", "ca-certificates"], APT);
    if (got.code !== 0) stop("Не установились git и curl", got);
  }
  mark(20, "Docker");
  const ready = async () => (await ctx.sh("docker", ["version", "--format", "{{.Server.Version}}"])).code === 0 && (await ctx.sh("docker", ["compose", "version"])).code === 0;
  let had = await ready();
  if (!had && (await ctx.sh("sh", ["-c", "command -v docker"])).code === 0) {
    await ctx.sh("systemctl", ["enable", "--now", "docker"]);
    had = await ready();
    if (!had) await ctx.sh("apt-get", ["install", "-y", "docker-compose-plugin"], APT);
    if (!had) await ctx.sh("apt-get", ["install", "-y", "docker-compose-v2"], APT);
    had = await ready();
  }
  if (!had) {
    const fetched = await ctx.sh("curl", ["-fsSL", "--proto", "=https", "--max-time", "60", "https://get.docker.com", "-o", `${WORK}/get-docker.sh`]);
    if (fetched.code === 0) await ctx.sh("sh", [`${WORK}/get-docker.sh`], APT);
    if (!(await ready())) await ctx.sh("apt-get", ["install", "-y", "docker.io", "docker-compose-v2"], APT);
    await ctx.sh("systemctl", ["enable", "--now", "docker"]);
    if (!(await ready())) stop("Docker не установился");
  }
  mark(80, "Проверяю загрузку образов");
  if ((await ctx.sh("docker", ["pull", "-q", "postgres:16-alpine"])).code !== 0) {
    // Only when Docker Hub does not answer: a mirror needs a restart of Docker, and other containers may live here.
    const before = await readFile("/etc/docker/daemon.json", "utf8").catch(() => "");
    let json = {};
    try { json = JSON.parse(before || "{}"); } catch { stop("Файл /etc/docker/daemon.json повреждён, исправьте его"); }
    json["registry-mirrors"] = [...new Set([...(json["registry-mirrors"] || []), ...(ctx.job.mirrors?.docker?.length ? ctx.job.mirrors.docker : ["https://mirror.gcr.io"])])];
    await ctx.write("/etc/docker/daemon.json", JSON.stringify(json, null, 2), 0o644);
    await ctx.sh("systemctl", ["restart", "docker"]);
    const again = await ctx.sh("docker", ["pull", "-q", "postgres:16-alpine"]);
    if (again.code !== 0) stop("Образы Docker не скачиваются", again);
  }
  return had ? "Docker уже был" : "Docker установлен";
}
const APT = { env: { DEBIAN_FRONTEND: "noninteractive" } };

async function code(ctx) {
  const token = ctx.env.BACKUP_GITHUB_TOKEN || "";
  const env = { GIT_TERMINAL_PROMPT: "0" };
  if (token) {
    await ctx.write(`${WORK}/askpass`, "#!/bin/sh\ncase \"$1\" in\n  *Username*) printf '%s\\n' x-access-token ;;\n  *) printf '%s\\n' \"$BACKUP_GITHUB_TOKEN\" ;;\nesac\n", 0o700);
    Object.assign(env, { GIT_ASKPASS: `${WORK}/askpass`, BACKUP_GITHUB_TOKEN: token });
  }
  let sha = String(ctx.job.commit || "");
  if (ctx.job.latest || !sha) {
    const remote = await ctx.sh("git", ["ls-remote", REPO, `refs/heads/${ctx.job.branch}`], { env });
    sha = remote.out.trim().split(/\s+/)[0] || "";
  }
  if (!/^[0-9a-f]{40}$/i.test(sha)) stop("Версия сайта для копии не определилась");
  // A repository of its own and one pinned commit: nothing depends on what the branch points to right now.
  await ctx.sh("git", ["init", "-q", SRC]);
  const got = await ctx.sh("git", ["-C", SRC, "fetch", "--depth", "1", REPO, sha], { env });
  if (got.code !== 0) stop("Код не скачался", got);
  const out = await ctx.sh("git", ["-C", SRC, "checkout", "-q", "--force", "--detach", sha]);
  const head = await ctx.sh("git", ["-C", SRC, "rev-parse", "HEAD"]);
  if (out.code !== 0 || head.out.trim() !== sha) stop("Скачан не тот код", out);
  await ctx.drop("BACKUP_GITHUB_TOKEN");
  ctx.state.commit = sha;
  return sha.slice(0, 8);
}

async function config(ctx) {
  const files = composeFiles(ctx.env, { commit: ctx.state.commit, vars: ctx.state.vars, image: ctx.state.image });
  await ctx.write(`${SRC}/.env`, files.env, 0o600);
  await ctx.write(`${SRC}/docker-compose.override.yml`, files.override, 0o600);
  const check = await compose(ctx, ["config", "-q"]);
  if (check.code !== 0) stop("Настройки не читаются", check);
  return "Настройки записаны";
}

/** GitHub has built and checked an image of the very same commit: taking it saves the long build and the memory it needs. */
export async function takeReady(ctx) {
  const image = `${READY}:sha-${ctx.state.commit}`;
  const got = await ctx.sh("docker", ["pull", "-q", image]);
  if (got.code !== 0) return false;
  const seen = await ctx.sh("docker", ["image", "inspect", "-f", '{{index .Config.Labels "org.opencontainers.image.revision"}}', image]);
  if (seen.code !== 0 || seen.out.trim() !== ctx.state.commit) return false;
  // It must also run here: the image of another processor is taken without a word.
  if ((await ctx.sh("docker", ["run", "--rm", "--network", "none", "--entrypoint", "node", image, "-e", "process.exit(0)"])).code !== 0) return false;
  ctx.state.image = image;
  await config(ctx);
  return true;
}
async function build(ctx, mark) {
  mark(5, "Ищу готовый образ");
  if (await takeReady(ctx)) return "Взят готовый образ с GitHub";
  const list = ctx.job.mirrors?.npm?.length ? ctx.job.mirrors.npm : ["https://registry.npmjs.org"];
  let last;
  for (const [index, registry] of list.entries()) {
    mark(10 + index * 5, "Сборка идёт 5–20 минут");
    last = await compose(ctx, ["build", "--build-arg", `NPM_REGISTRY=${registry}`, "app"]);
    if (last.code === 0) return "Образ собран";
    ctx.note("warn", `Сборка через ${new URL(registry).hostname} не прошла: ${lastLine(last.err)}`);
  }
  stop("Сборка не прошла", last);
}

/** The direct way first; the SSH channel of the site if the database does not open from here. */
async function reach(ctx) {
  const raw = ctx.env.BACKUP_SOURCE_DATABASE_URL || "";
  if (!sourceEnv(raw)) stop("Ссылка на исходную базу не читается");
  let failed;
  for (const env of [sourceEnv(raw), ...(ctx.job.tunnelPort ? [sourceEnv(raw, ctx.job.tunnelPort)] : [])]) {
    const run = await ctx.sh("docker", pgTool("postgres:16-alpine", env, ["psql", "-tAc", "show server_version_num"]), { env });
    const major = postgresMajor(run.out.trim());
    if (run.code === 0 && major) return { env, major };
    failed ??= run;
  }
  stop("Исходная база не отвечает с этого сервера. Откройте её порт для этого IP и повторите этап", failed);
}

async function database(ctx, mark) {
  await mkdir(DUMPS, { recursive: true, mode: 0o700 }).catch(() => undefined);
  await ctx.sh("chmod", ["700", DUMPS]);
  const { env, major } = await reach(ctx);
  const tool = `postgres:${major}-alpine`;
  const ask = async (sql) => {
    const run = await ctx.sh("docker", pgTool(tool, env, ["psql", "-v", "ON_ERROR_STOP=1", "-tAc", sql]), { env });
    if (run.code !== 0) stop("Исходная база не ответила", run);
    return run.out.trim();
  };

  // The server's own database: a new volume takes the version of the source, an old one keeps its own.
  const held = await ctx.sh("docker", ["run", "--rm", "-v", "vvvion_pgdata:/d", "postgres:16-alpine", "sh", "-c", "cat /d/PG_VERSION 2>/dev/null || cat /d/*/docker/PG_VERSION 2>/dev/null || true"]);
  const old = held.out.trim();
  if (old && Number(old) < Number(major)) stop(`На сервере уже есть база PostgreSQL ${old}, а переносится ${major}. Очистите сервер кнопкой ниже и начните заново`);
  const own = old || major;
  ctx.state.vars = { POSTGRES_MAJOR: own, PG_VOLUME_PATH: Number(own) >= 18 ? "/var/lib/postgresql" : "/var/lib/postgresql/data" };
  await config(ctx);

  mark(5, "Снимаю копию");
  const size = Number(await ask("select pg_database_size(current_database())")) || 0;
  const name = `db-${ctx.job.id}.dump`;
  // Several tables at once, as many as this server can take. The channel through the site carries one.
  const lines = env.PGHOST === "127.0.0.1" && ctx.job.tunnelPort ? 1 : Math.max(1, Math.min(4, ctx.cores || 1));
  await rm(`${DUMPS}/${name}`, { force: true, recursive: true }).catch(() => undefined);
  const timer = setInterval(() => { void ctx.weigh(`${DUMPS}/${name}`).then((bytes) => mark(5 + Math.round(percentOf(bytes, size * 0.4) * 0.4), `Скопировано ${Math.round(bytes / 1024 ** 2)} МБ`)); }, 5000);
  const dumped = await ctx.sh("docker", pgTool(tool, env, ["pg_dump", "-Fd", "-j", String(lines), "--no-owner", "--no-acl", "-f", `/backup/${name}`], true), { env }).finally(() => clearInterval(timer));
  if (dumped.code !== 0) stop("Копия базы не снялась", dumped);
  const source = {};
  const names = JSON.parse(await ask(TABLES_SQL) || "[]");
  for (let at = 0; at < names.length; at += 50) Object.assign(source, JSON.parse(await ask(countsSql(names.slice(at, at + 50)))));

  mark(50, "Запускаю базу на новом сервере");
  const up = await compose(ctx, ["up", "-d", "--wait", "db"]);
  if (up.code !== 0) stop("База на новом сервере не запустилась", up);
  // A volume from an earlier attempt remembers its old password.
  const pass = await psql(ctx, `alter user vvvion password '${String(ctx.env.POSTGRES_PASSWORD).replaceAll("'", "''")}';\n`);
  if (pass.code !== 0) stop("Пароль новой базы не задался", pass);
  const listed = await compose(ctx, ["exec", "-T", "db", "pg_restore", "-l", `/backup/${name}`]);
  if (listed.code !== 0) stop("Копия базы повреждена", listed);
  const available = await psql(ctx, "select name from pg_available_extensions;\n");
  const list = restoreList(listed.out, available.out.split("\n").map((line) => line.trim()));
  if (list.dropped.length) ctx.warn(`Нет расширений ${list.dropped.join(", ")}: сайту они не нужны`);
  await ctx.write(`${DUMPS}/${name}.list`, list.text, 0o600);

  // The copy is restored beside whatever is here and takes its name only when it is complete.
  mark(60, "Восстанавливаю");
  await compose(ctx, ["stop", "app"]);
  const fresh = await psql(ctx, "drop database if exists vvvion_new with (force);\ncreate database vvvion_new template template0;\n");
  if (fresh.code !== 0) stop("Новая база не создалась", fresh);
  const restored = await compose(ctx, ["exec", "-T", "db", "pg_restore", "-U", "vvvion", "--no-owner", "--no-acl", "--exit-on-error", "-j", String(Math.max(1, Math.min(4, ctx.cores || 1))), "-L", `/backup/${name}.list`, "-d", "vvvion_new", `/backup/${name}`]);
  if (restored.code !== 0) stop("Данные не восстановились", restored);
  mark(90, "Сверяю строки");
  const copy = {};
  const arrived = JSON.parse((await psql(ctx, `${TABLES_SQL};\n`, "vvvion_new")).out.trim() || "[]");
  for (let at = 0; at < arrived.length; at += 50) Object.assign(copy, JSON.parse((await psql(ctx, `${countsSql(arrived.slice(at, at + 50))};\n`, "vvvion_new")).out.trim() || "{}"));
  const verdict = compareCounts(source, copy);
  ctx.state.counts = verdict.rows.slice(0, 40);
  if (verdict.failed) stop(`Строки не сошлись: ${verdict.rows.filter((row) => row.level === "fail").slice(0, 4).map((row) => row.key).join(", ") || "база пустая"}`);
  await psql(ctx, "analyze;\n", "vvvion_new");

  const used = Number((await psql(ctx, "select count(*) from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r';\n", "vvvion")).out.trim() || 0);
  const kept = `vvvion_before_${new Date().toISOString().replace(/\D/g, "").slice(0, 12)}`;
  const swapped = await psql(ctx, [
    "select pg_terminate_backend(pid) from pg_stat_activity where datname in ('vvvion', 'vvvion_new') and pid <> pg_backend_pid();",
    ...(used ? ["begin;", `alter database vvvion rename to ${kept};`] : ["drop database if exists vvvion with (force);", "begin;"]),
    "alter database vvvion_new rename to vvvion;",
    "commit;",
  ].join("\n"));
  if (swapped.code !== 0) stop("Новая база не встала на место старой", swapped);
  if (used) ctx.warn(`Прежняя база этого сервера сохранена как ${kept}`);
  await rm(`${DUMPS}/${name}`, { force: true, recursive: true }).catch(() => undefined);
  await rm(`${DUMPS}/${name}.list`, { force: true }).catch(() => undefined);
  await ctx.drop("BACKUP_SOURCE_DATABASE_URL");
  return `Перенесено таблиц: ${verdict.rows.length}`;
}

/** One piece of a file from a MegaDisk node, by the certificate that the site has pinned for it. */
function nodeStream(node, path, headers) {
  const https = node.tls && node.tls !== "none";
  const name = node.tls === "letsencrypt" ? node.domain : node.host;
  const pin = node.tls === "pinned" ? new X509Certificate(node.cert).fingerprint256 : "";
  return new Promise((resolve, reject) => {
    const req = (https ? httpsRequest : httpRequest)({
      host: node.tls === "letsencrypt" ? node.domain : node.host, port: node.port, path, headers: { Authorization: `Bearer ${node.token}`, ...headers }, timeout: 60_000,
      ...(pin ? { ca: node.cert, checkServerIdentity: (_host, peer) => checkServerIdentity(name, peer) || (peer.fingerprint256 === pin ? undefined : new Error("cert")) } : {}),
    }, (res) => {
      if (res.statusCode === 200) resolve(res);
      else { res.resume(); reject(new Error(`ответ ${res.statusCode}`)); }
    });
    req.on("timeout", () => req.destroy(new Error("таймаут")));
    req.on("error", reject);
    req.end();
  });
}

export async function copyBlob(ctx, node, file, root = MIRROR) {
  const dest = `${root}/${blobPath(node.id, file.userId, file.id)}`;
  if ((await ctx.size(dest)) === file.bytes) return;
  const part = `${dest}.part`;
  await mkdir(dirname(part), { recursive: true, mode: 0o700 });
  for (let attempt = 0; ; attempt += 1) {
    let have = await ctx.size(part);
    if (have > file.bytes) { await rm(part, { force: true }); have = 0; }
    if (have === file.bytes) break;
    try {
      const res = await nodeStream(node, `/blob/${megaKey(file.userId)}/${file.id}`, { "X-Start": String(have) });
      await pipeline(res, createWriteStream(part, { flags: "a", mode: 0o600 }));
      if ((await ctx.size(part)) === have) throw new Error("пустой ответ");
    } catch (error) {
      if (attempt >= 3 || ctx.state.canceled) throw error;
      await ctx.sleep(1000 * (attempt + 1));
    }
  }
  await rename(part, dest);
}

async function mega(ctx, mark) {
  const nodes = JSON.parse((await psql(ctx, "select coalesce(json_agg(json_build_object('id', id, 'host', host, 'port', agent_port, 'token', agent_token, 'tls', tls_mode, 'domain', tls_domain, 'cert', cert_pem)), '[]') from mega_nodes;\n", "vvvion")).out.trim() || "[]");
  const total = Number((await psql(ctx, "select coalesce(sum(bytes), 0) from mega_entries where kind = 'file' and status = 'ok' and node_id is not null;\n", "vvvion")).out.trim() || 0);
  const free = await ctx.free(MIRROR);
  if (free && free < total * 1.05) stop(`Для зеркала файлов нужно ${Math.ceil(total / GIB)} ГБ, свободно ${Math.floor(free / GIB)} ГБ`);
  let done = 0;
  const bad = {};
  for (const node of nodes) {
    try { node.token = openSeal(node.token, ctx.env.BETTER_AUTH_SECRET); } catch { bad[node.host] = "ключ не читается"; continue; }
    ctx.secrets.push(node.token);
    let after = "";
    for (;;) {
      const page = JSON.parse((await psql(ctx, `select coalesce(json_agg(t), '[]') from (select id, user_id as "userId", bytes::float8 as bytes from mega_entries where node_id = '${String(node.id).replaceAll("'", "''")}' and kind = 'file' and status = 'ok' and id > '${after}' order by id limit 500) t;\n`, "vvvion")).out.trim() || "[]");
      if (!page.length) break;
      after = page.at(-1).id;
      for (const file of page) {
        if (ctx.state.canceled) return "";
        try { await copyBlob(ctx, node, file); } catch (error) { bad[node.host] = (typeof bad[node.host] === "number" ? bad[node.host] : 0) + 1; ctx.note("warn", `Файл с узла ${node.host}: ${error.message}`); }
        done += file.bytes;
        mark(percentOf(done, total), `${(done / GIB).toFixed(1)} из ${(total / GIB).toFixed(1)} ГБ`);
      }
    }
  }
  const trouble = Object.entries(bad).map(([host, what]) => `${host} (${typeof what === "number" ? `файлов: ${what}` : what})`);
  if (trouble.length) ctx.warn(`Не всё попало в зеркало: ${trouble.join(", ")}. Файлы остались на своих узлах`);
  return trouble.length ? "Зеркало собрано не полностью" : "Зеркало собрано";
}

async function healthOf(ctx) {
  const run = await ctx.sh("curl", ["-fsS", "--max-time", "10", `http://127.0.0.1:${ctx.job.appPort}/api/health`]);
  try { return JSON.parse(run.out); } catch { return null; }
}

async function start(ctx, mark) {
  const up = await compose(ctx, ["up", "-d"]);
  if (up.code !== 0) stop("Контейнеры не запустились", up);
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const health = await healthOf(ctx);
    if (health?.ok && health.db) return "Сайт запущен";
    mark(Math.min(95, 20 + attempt * 2), "Жду ответа сайта");
    await ctx.sleep(5000);
    if (ctx.state.canceled) return "";
  }
  const logs = await compose(ctx, ["logs", "--no-color", "--tail", "15", "app"]);
  stop("Сайт не ответил за 5 минут", logs);
}

async function verify(ctx) {
  const health = await healthOf(ctx);
  if (!health?.ok || !health.db) stop("Сайт перестал отвечать");
  if (ctx.state.commit && health.commit !== ctx.state.commit) stop("Запущена не та версия сайта");
  const migrations = await psql(ctx, "select count(*) from _migrations;\n", "vvvion");
  if (!(Number(migrations.out.trim()) > 0)) stop("В базе нет отметок об обновлениях", migrations);
  ctx.state.result = { health: `версия ${String(health.commit).slice(0, 8)}, база отвечает`, counts: ctx.state.counts || [], warnings: ctx.state.warnings || [] };
  return "Сайт отвечает, данные сверены";
}

/** The words for Caddy: the site and, for the main domain, the address of the mobile apps. */
export function caddyWords(publicUrl, appPort, mobile = "") {
  const url = new URL(publicUrl);
  if (url.protocol !== "https:" || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(url.hostname)) return "";
  const site = `${url.hostname} {
	encode zstd gzip
	header Strict-Transport-Security "max-age=2592000"
	reverse_proxy 127.0.0.1:${appPort} {
		flush_interval -1
	}
}
`;
  return site + (url.hostname === "vvvion.space" && mobile ? `\n${mobile.replaceAll("127.0.0.1:18080", `127.0.0.1:${appPort}`)}\n` : "");
}
async function https(ctx, mark) {
  const mobile = await readFile(`${SRC}/deploy/caddy/mobile-backend.Caddyfile`, "utf8").catch(() => "");
  const words = caddyWords(ctx.env.BETTER_AUTH_URL || "", ctx.job.appPort, mobile);
  if (!words) return "Адрес сайта без https, сертификат не нужен";
  await ctx.sh("docker", ["rm", "-f", "vvvion-caddy"]);
  const busy = await ctx.sh("sh", ["-c", "ss -Hltn 'sport = :80 or sport = :443' | head -1"]);
  if (busy.out.trim()) { ctx.warn("Порты 80 и 443 заняты другой программой: HTTPS настройте в ней сами"); return "Порты уже заняты"; }
  await mkdir(`${ROOT}/caddy`, { recursive: true, mode: 0o755 });
  await ctx.write(`${ROOT}/caddy/Caddyfile`, words, 0o644);
  mark(30, "Скачиваю Caddy");
  const image = "caddy:2-alpine";
  const checked = await ctx.sh("docker", ["run", "--rm", "-v", `${ROOT}/caddy:/etc/caddy:ro`, image, "caddy", "validate", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile"]);
  if (checked.code !== 0) stop("Настройки Caddy не прошли проверку", checked);
  const up = await ctx.sh("docker", ["run", "-d", "--name", "vvvion-caddy", "--restart", "unless-stopped", "--network", "host", "-v", `${ROOT}/caddy:/etc/caddy:ro`, "-v", "vvvion_caddy:/data", image]);
  if (up.code !== 0) stop("Caddy не запустился", up);
  await ctx.sh("sh", ["-c", "command -v ufw >/dev/null && ufw status | grep -q 'Status: active' && { ufw allow 80/tcp; ufw allow 443; } || true"]);
  await ctx.sleep(3000);
  const alive = await ctx.sh("docker", ["inspect", "-f", "{{.State.Running}}", "vvvion-caddy"]);
  if (alive.out.trim() !== "true") stop("Caddy остановился сразу после запуска", await ctx.sh("docker", ["logs", "--tail", "5", "vvvion-caddy"]));
  return "Сертификат выпустится сам, как только домен укажет на этот сервер";
}

const RUN = { preflight, system, code, config, build, database, mega, start, verify, https };

export async function executeStep(key, ctx) {
  const step = ctx.state.steps[key];
  if (step.status === "done" || step.status === "skipped") return step;
  Object.assign(step, { status: "running", percent: 0, detail: "" });
  const mark = (percent, detail) => { if (step.status === "running") Object.assign(step, { percent: Math.max(step.percent, percent), detail: scrub(detail || "", ctx.secrets) }); };
  try {
    const detail = await RUN[key](ctx, mark);
    if (ctx.state.canceled) return step;
    if (step.status === "running") Object.assign(step, { status: "done", percent: 100, detail: scrub(detail, ctx.secrets) });
  } catch (error) {
    if (ctx.state.canceled || step.status === "skipped") return step;
    Object.assign(step, { status: "failed", detail: scrub(error instanceof StepError ? error.message : `Сбой: ${error?.message || error}`, ctx.secrets) });
    ctx.note("error", step.detail);
  }
  return step;
}

export function applyCommand(ctx, command) {
  const { state } = ctx;
  if (command === "cancel") { state.canceled = true; ctx.kill(); }
  if (command === "pause") state.paused = true;
  if (command === "continue") state.paused = false;
  const [what, key] = command.split(":");
  const step = state.steps[key];
  if (what === "retry" && step?.status === "failed") { Object.assign(step, { status: "pending", percent: 0, detail: "" }); state.paused = false; }
  if (what === "skip" && key === "mega" && step && step.status !== "done") { const live = step.status === "running"; Object.assign(step, { status: "skipped", percent: 100, detail: "Пропущено" }); if (live) ctx.kill(); }
}

/** The next thing to do, or why there is nothing to do right now. */
export function nextStep(state, options) {
  if (state.canceled) return { over: "canceled" };
  const key = enabledSteps(options).find((item) => !["done", "skipped"].includes(state.steps[item]?.status));
  if (!key) return { over: "done" };
  if (state.steps[key].status === "failed" || state.paused) return { wait: true };
  return { key };
}

// ---------- the running service ----------

function run(children, cmd, args, opts = {}) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd: opts.cwd, env: { ...process.env, ...opts.env }, stdio: ["pipe", "pipe", "pipe"] });
    children.add(child);
    const keep = { out: "", err: "" };
    // Builds are talkative: the beginning of a long output is of no use.
    const take = (name, limit) => (chunk) => { keep[name] = (keep[name] + chunk).slice(-limit); };
    child.stdout.setEncoding("utf8").on("data", take("out", 16 * 1024 * 1024));
    child.stderr.setEncoding("utf8").on("data", take("err", 64 * 1024));
    child.stdin.on("error", () => undefined);
    child.stdin.end(opts.input ?? "");
    const done = (result) => { children.delete(child); resolve(result); };
    child.on("close", (exit) => done({ code: exit ?? 1, ...keep }));
    child.on("error", (error) => done({ code: 1, out: "", err: error.message }));
  });
}

async function live() {
  const job = JSON.parse(await readFile(`${WORK}/job.json`, "utf8"));
  const env = parseEnv(await readFile(`${WORK}/.env`, "utf8").catch(() => ""));
  const secrets = [job.token, ...Object.values(env).filter((item) => item && item.length >= 8)];
  try { if (env.BACKUP_SOURCE_DATABASE_URL) secrets.push(decodeURIComponent(new URL(env.BACKUP_SOURCE_DATABASE_URL).password)); } catch { /* the step will say so */ }
  // The state belongs to one job: a new move on the same server starts from the beginning.
  const saved = await readFile(`${WORK}/state.json`, "utf8").then(JSON.parse).catch(() => null);
  const state = saved?.job === job.id && saved.steps ? saved : blankState(job);
  for (const step of Object.values(state.steps)) if (step.status === "running") step.status = "pending";
  const children = new Set();
  const logs = [];
  const memory = await readFile("/proc/meminfo", "utf8").catch(() => "");
  const meminfo = (name) => Number(new RegExp(`${name}:\\s+(\\d+)`).exec(memory)?.[1] || 0) * 1024;
  const write = async (path, text, mode = 0o600) => {
    await mkdir(dirname(path), { recursive: true });
    const tmp = `${path}.${randomBytes(4).toString("hex")}`;
    await writeFile(tmp, text, { mode });
    await rename(tmp, path);
  };
  const ctx = {
    job, env, secrets, state, facts: { mem: meminfo("MemTotal"), swap: meminfo("SwapTotal") }, cores: cpus().length, write,
    sh: (cmd, args, opts) => run(children, cmd, args, opts),
    kill: () => { for (const child of children) child.kill("SIGTERM"); },
    weigh: async (path) => Number((await run(children, "du", ["-sB1", path])).out.split(/\s/)[0]) || 0,
    size: (path) => stat(path).then((info) => info.size, () => 0),
    free: async (path) => { await mkdir(path, { recursive: true, mode: 0o700 }); return Number((await run(children, "df", ["-B1", "--output=avail", path])).out.trim().split("\n").at(-1)) || 0; },
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    note: (level, text) => {
      const line = scrub(text, secrets);
      logs.push({ level, step: Object.entries(state.steps).find(([, step]) => step.status === "running")?.[0] || "", text: line });
      void appendFile(`${WORK}/agent.log`, `${new Date().toISOString()} ${line}\n`, { mode: 0o600 }).catch(() => undefined);
    },
    warn: (text) => { state.warnings = [...(state.warnings || []), scrub(text, secrets)].slice(-10); ctx.note("warn", text); },
    drop: async (name) => {
      delete env[name];
      await write(`${WORK}/.env`, Object.entries(env).map(([key, value]) => `${key}=${JSON.stringify(value)}`).join("\n") + "\n");
    },
  };

  let sending = Promise.resolve();
  let refused = 0;
  /** Reports carry the whole state, so a lost one costs nothing: the next brings everything. */
  const report = () => (sending = sending.then(async () => {
    await write(`${WORK}/state.json`, JSON.stringify(state));
    const sent = logs.slice(0, 40);
    state.seq += 1;
    try {
      const response = await fetch(`${job.site}/api/backup/report`, {
        method: "POST", signal: AbortSignal.timeout(20_000),
        headers: { authorization: `Bearer ${job.token}`, "content-type": "application/json" },
        body: JSON.stringify({ jobId: job.id, seq: state.seq, logs: sent, result: state.result, steps: Object.entries(state.steps).map(([key, step]) => ({ key, status: step.status, percent: step.percent, detail: step.detail })) }),
      });
      if (response.status === 401) { refused += 1; return; }
      if (!response.ok) return;
      refused = 0;
      logs.splice(0, sent.length);
      for (const command of (await response.json()).commands || []) applyCommand(ctx, String(command));
    } catch { /* the site may be away; the work does not wait for it */ }
  }));

  const beat = setInterval(() => void report(), 10_000);
  const until = Date.now() + 71 * 3600_000;
  for (;;) {
    const next = nextStep(state, job.options);
    if (next.over) break;
    if (next.key) {
      ctx.note("info", `Этап: ${next.key}`);
      await executeStep(next.key, ctx);
      await report();
      continue;
    }
    // Paused or failed: stay and listen for a button in the admin panel.
    if (Date.now() > until || refused > 30) break;
    await ctx.sleep(3000);
  }
  clearInterval(beat);
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const before = refused;
    await report();
    if (!logs.length || refused > before) break;
    await ctx.sleep(10_000);
  }
  await rm(`${WORK}/.env`, { force: true });
  await rm(`${WORK}/askpass`, { force: true });
  if (state.canceled) await rm(`${DUMPS}/db-${job.id}.dump`, { force: true, recursive: true });
  await run(children, "systemctl", ["disable", "vvvion-migrate"]);
}

const main = process.argv[1] ? pathToFileURL(process.argv[1]).href : "";
if (import.meta.url === main && process.argv[2] === "run") {
  live().then(() => process.exit(0), async (error) => {
    await appendFile(`${WORK}/agent.log`, `${scrub(error instanceof Error ? error.message : "fail", [])}\n`).catch(() => undefined);
    process.exit(1);
  });
}
