import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import {
  appPortOk,
  buildEnv,
  envAllowlist,
  envNameAllowed,
  envPresence,
  maskHost,
  normalizeMirrors,
  publicUrlOk,
  randomPassword,
  requiredDiskBytes,
} from "@/lib/backup/plan";
import { sshPortOk, sshUserOk } from "@/lib/social/mega-plan";

/** What a code from the administrator's mailbox can allow. Reading a status needs no code. */
export type BackupAction = "start" | "wipe" | "schedule-on" | "schedule-off" | "db-copy";

function denied(): never {
  throw new Error("Недостаточно прав");
}

function bad(): never {
  throw new Error("Данные не подходят");
}

function simulateOn(): boolean {
  return process.env.BACKUP_SIMULATE === "1" && process.env.NODE_ENV !== "production";
}

async function admin(userId: string) {
  const { assertAdmin } = await import("@/lib/social/access");
  try {
    await assertAdmin(userId);
  } catch {
    denied();
  }
}

type Target = ReturnType<typeof readTarget>;
const sshOf = (form: Target) => ({ host: form.host, port: form.sshPort, username: form.user, secret: form.secret, hostKey: form.hostKey, appPort: form.appPort });

/** The code is bound to everything that the action touches; the text goes into the letter. */
async function describe(action: BackupAction, data: unknown): Promise<{ scope: string; detail: string }> {
  const { createHash } = await import("node:crypto");
  const seal = (parts: unknown[]) => createHash("sha256").update(JSON.stringify([action, ...parts])).digest("hex");
  if (action === "db-copy") {
    const { link, replace } = await readLink(data);
    return { scope: seal([link.url, replace]), detail: `Скопировать базу сайта в «${link.name}» на ${link.host}${replace ? " и заменить лежащую там копию" : ""}.` };
  }
  const form = readTarget(data);
  if (!form.hostKey) throw new Error("Сначала проверьте сервер и подтвердите его отпечаток");
  const where = [form.host, form.sshPort, form.user, form.hostKey, form.appPort];
  if (action === "start") {
    if (!publicUrlOk(form.publicUrl)) throw new Error("Адрес нового сайта должен начинаться с https://");
    const what = [form.code && "код", form.database && "базу", form.settings && "ключи и настройки", form.mega && "файлы Мегадиска", form.https && "HTTPS через Caddy"].filter(Boolean).join(", ");
    return { scope: seal([...where, form.publicUrl, form.code, form.database, form.settings, form.mega, form.https, form.overwrite, form.latest, form.commit, form.databaseUrl, form.mirrors]), detail: `Перенести на сервер ${form.host} ${what}. Адрес копии: ${form.publicUrl}.` };
  }
  if (action === "wipe") return { scope: seal(where), detail: `Удалить копию сайта и её базу с сервера ${form.host}.` };
  return { scope: seal(where), detail: `${action === "schedule-on" ? "Включить" : "Выключить"} расписание задач на сервере ${form.host}.` };
}

async function confirmed(userId: string, action: BackupAction, data: unknown) {
  const { takeActionCode } = await import("@/lib/mail/codes.server");
  await takeActionCode(userId, (await describe(action, data)).scope, String(asRecord(data).mailCode || ""));
}

export const backupSendCode = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => input)
  .handler(async ({ context, data }) => {
    await admin(context.userId);
    const action = String(asRecord(data).action || "") as BackupAction;
    if (!["start", "wipe", "schedule-on", "schedule-off", "db-copy"].includes(action)) bad();
    const { scope, detail } = await describe(action, data);
    const { sendActionCode } = await import("@/lib/mail/codes.server");
    return sendActionCode(context.userId, scope, detail);
  });

export const backupEnvList = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    await admin(context.userId);
    const names = Object.keys(process.env).filter(envNameAllowed).sort();
    const known = [...new Set([...envAllowlist(), ...names])].sort();
    return { names: envPresence(process.env, known), simulate: simulateOn() };
  });

export const backupProbe = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => input)
  .handler(async ({ context, data }) => {
    await admin(context.userId);
    const form = readTarget(data);
    if (simulateOn()) {
      return {
        needConfirm: !form.hostKey,
        fingerprint: form.hostKey ? undefined : "SHA256:SIMULATEDFINGERPRINT",
        checks: form.hostKey ? [{ key: "os", level: "ok" as const, text: "Ubuntu 22.04" }, { key: "mem", level: "warn" as const, text: "Мало памяти: создам swap 2 ГБ" }] : [],
        canStart: Boolean(form.hostKey),
      };
    }
    const { probeServer } = await import("@/lib/backup/ssh.server");
    const sizes = await sourceSizes(form);
    return probeServer(sshOf(form), requiredDiskBytes(sizes.db, sizes.mega), form.overwrite, form.database ? sourceOf(form) : null);
  });

export const backupStart = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => input)
  .handler(async ({ context, data }) => {
    await admin(context.userId);
    const form = readTarget(data);
    if (!form.hostKey || !publicUrlOk(form.publicUrl)) bad();
    const source = form.database ? sourceOf(form) : null;
    if (form.database && !source && !simulateOn()) throw new Error("Ссылка на исходную базу не читается");
    await confirmed(context.userId, "start", data);
    const { createJob, readJob, withDb } = await import("@/lib/backup/jobs.server");
    const created = await withDb((db) => createJob(db, {
      userId: context.userId,
      hostMasked: maskHost(form.host),
      sshPort: form.sshPort,
      sshUser: form.user,
      appPort: form.appPort,
      publicUrl: form.publicUrl,
      options: { code: form.code, database: form.database, settings: form.settings, mega: form.mega, https: form.https, commit: form.commit, latest: form.latest, overwrite: form.overwrite },
    }));
    if ("error" in created) throw new Error("Уже идёт другой перенос");
    if (simulateOn()) {
      const { startSimulation } = await import("@/lib/backup/simulate.server");
      startSimulation(created.id, created.token, form.fail);
      return { ok: true, id: created.id };
    }
    const env = buildEnv({
      publicUrl: form.publicUrl,
      appPort: form.appPort,
      postgresPassword: randomPassword(),
      include: form.settings ? form.include : [],
      source: process.env,
      sourceDatabaseUrl: form.database ? form.databaseUrl || process.env.DATABASE_URL : "",
      githubToken: form.github,
    });
    /** The channel to the database is needed until its step is over. */
    const busy = () => withDb(async (db) => {
      const rows = await db.query<{ busy: boolean }>("select (j.status in ('running','paused','failed') and s.status not in ('done','skipped')) as busy from backup_jobs j join backup_steps s on s.job_id = j.id and s.key = 'database' where j.id = $1", [created.id]);
      return rows[0]?.busy === true;
    });
    try {
      const { launchAgent } = await import("@/lib/backup/ssh.server");
      const commit = form.latest ? "" : (form.commit || process.env.VVVION_BUILD_SHA || "");
      await launchAgent(
        sshOf(form),
        {
          job: { id: created.id, token: created.token, site: process.env.BETTER_AUTH_URL || form.origin, commit, branch: "uiux-polish-3.0.1", latest: form.latest, appPort: form.appPort, options: { code: form.code, database: form.database, settings: form.settings, mega: form.mega }, mirrors: form.mirrors },
          envText: renderEnv(env),
        },
        source,
        busy,
      );
      const deadline = Date.now() + 40_000;
      while (Date.now() < deadline) {
        const row = await withDb((db) => readJob(db, created.id));
        if (row?.heartbeat_at) break;
        await new Promise((resolve) => setTimeout(resolve, 2000));
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Перенос не запустился";
      const { failJob } = await import("@/lib/backup/jobs.server");
      await withDb((db) => failJob(db, created.id, message)).catch(() => undefined);
      throw new Error(message.slice(0, 180));
    }
    return { ok: true, id: created.id };
  });

/** What is on both ends of the link. Nothing is written there. */
export const backupDbLook = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => input)
  .handler(async ({ context, data }) => {
    await admin(context.userId);
    const { link } = await readLink(data);
    const { lookAtDb } = await import("@/lib/backup/db-copy");
    return lookAtDb(ownDatabase(), link);
  });

export const backupDbCopy = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => input)
  .handler(async ({ context, data }) => {
    await admin(context.userId);
    const { link, replace } = await readLink(data);
    ownDatabase();
    await confirmed(context.userId, "db-copy", data);
    const { startDbCopy } = await import("@/lib/backup/db-job.server");
    return startDbCopy(context.userId, ownDatabase(), link, replace);
  });

export const backupStatus = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => input)
  .handler(async ({ context, data }) => {
    await admin(context.userId);
    const id = data && typeof data === "object" && typeof (data as { id?: unknown }).id === "string" ? (data as { id: string }).id : undefined;
    const { jobView, withDb } = await import("@/lib/backup/jobs.server");
    return withDb((db) => jobView(db, id));
  });

export const backupCommand = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => input)
  .handler(async ({ context, data }) => {
    await admin(context.userId);
    const row = asRecord(data);
    const jobId = String(row.id || "");
    const command = String(row.command || "");
    if (!/^[a-z0-9:-]{3,40}$/.test(command)) bad();
    const { queueCommand, withDb } = await import("@/lib/backup/jobs.server");
    return withDb((db) => queueCommand(db, jobId, command));
  });

export const backupHistory = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    await admin(context.userId);
    const { history, withDb } = await import("@/lib/backup/jobs.server");
    return withDb((db) => history(db));
  });

export const backupSettings = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => input)
  .handler(async ({ context, data }) => {
    await admin(context.userId);
    const mirrors = normalizeMirrors(asRecord(data).mirrors ?? data);
    const { withDb } = await import("@/lib/backup/jobs.server");
    await withDb((db) => db.query("update backup_settings set mirrors = $1::jsonb, updated_at = now() where id = 1", [JSON.stringify(mirrors)]));
    return { mirrors };
  });

export const backupLoadSettings = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    await admin(context.userId);
    const { withDb } = await import("@/lib/backup/jobs.server");
    const rows = await withDb((db) => db.query<{ mirrors: unknown }>("select mirrors from backup_settings where id = 1"));
    return { mirrors: normalizeMirrors(rows[0]?.mirrors) };
  });

export const backupForget = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => input)
  .handler(async ({ context, data }) => {
    await admin(context.userId);
    const id = String(asRecord(data).id || "");
    const { removeHistory, withDb } = await import("@/lib/backup/jobs.server");
    return withDb((db) => removeHistory(db, id));
  });

export const backupLink = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => input)
  .handler(async ({ context, data }) => {
    await admin(context.userId);
    const form = readTarget(data);
    if (simulateOn()) return { text: "active\nимитация: служба отвечает" };
    const { serviceStatus } = await import("@/lib/backup/ssh.server");
    return { text: await serviceStatus(sshOf(form)) };
  });

export const backupWipe = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => input)
  .handler(async ({ context, data }) => {
    await admin(context.userId);
    const form = readTarget(data);
    await confirmed(context.userId, "wipe", data);
    if (simulateOn()) return { ok: true };
    const { wipeServer } = await import("@/lib/backup/ssh.server");
    await wipeServer(sshOf(form));
    return { ok: true };
  });

export const backupScheduleStatus = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => input)
  .handler(async ({ context, data }) => {
    await admin(context.userId);
    const form = readTarget(data);
    if (simulateOn()) return { schedule: "unknown" as const };
    const { checkSchedule } = await import("@/lib/backup/ssh.server");
    return { schedule: await checkSchedule(sshOf(form)) };
  });

export const backupSchedule = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => input)
  .handler(async ({ context, data }) => {
    await admin(context.userId);
    const form = readTarget(data);
    await confirmed(context.userId, form.enable ? "schedule-on" : "schedule-off", data);
    if (simulateOn()) return { schedule: "unknown" as const };
    const { setSchedule } = await import("@/lib/backup/ssh.server");
    return { schedule: await setSchedule(sshOf(form), form.enable, process.env.CRON_SECRET || process.env.PUSH_CRON_SECRET || "") };
  });

function asRecord(data: unknown): Record<string, unknown> {
  return data && typeof data === "object" ? data as Record<string, unknown> : {};
}

function readTarget(data: unknown) {
  const row = asRecord(data);
  const host = String(row.host || "").trim();
  const sshPort = Number(row.sshPort || 22);
  const user = String(row.user || "root").trim();
  const secret = String(row.secret || "");
  const appPort = Number(row.appPort || 3000);
  const hostKey = String(row.hostKey || "");
  if (!host || !secret || !sshUserOk(user) || !sshPortOk(sshPort) || !appPortOk(appPort, sshPort)) bad();
  return {
    host,
    sshPort,
    user,
    secret,
    appPort,
    hostKey,
    publicUrl: String(row.publicUrl || "").trim(),
    code: row.code !== false,
    database: row.database !== false,
    settings: row.settings !== false,
    mega: row.mega === true,
    https: row.https === true,
    overwrite: row.overwrite === true,
    latest: row.latest === true,
    commit: String(row.commit || "").trim(),
    include: Array.isArray(row.include) ? row.include.map(String).filter(envNameAllowed) : envAllowlist(),
    github: String(row.github || ""),
    databaseUrl: String(row.databaseUrl || "").trim(),
    origin: String(row.origin || ""),
    mirrors: normalizeMirrors(row.mirrors),
    fail: row.fail === true,
    enable: row.enable !== false,
  };
}

function ownDatabase(): string {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) throw new Error("У сайта нет своей базы PostgreSQL: копировать нечего");
  return url;
}

async function readLink(data: unknown) {
  const row = asRecord(data);
  const { parseDbLink } = await import("@/lib/backup/db-copy");
  const { lookupPublic } = await import("@/lib/security/net-guard");
  const link = parseDbLink(String(row.link || ""));
  await lookupPublic(link.host);
  return { link, replace: row.replace === true };
}

/** Where the source database lives, as this site sees it. */
function sourceOf(form: Target): { host: string; port: number } | null {
  try {
    const url = new URL(form.databaseUrl || process.env.DATABASE_URL || "");
    return url.hostname ? { host: url.hostname.replace(/^\[|\]$/g, "").replace(/-pooler(?=\..*\.neon\.tech$)/, ""), port: Number(url.port) || 5432 } : null;
  } catch {
    return null;
  }
}

async function sourceSizes(form: Target): Promise<{ db: number; mega: number }> {
  const { withDb } = await import("@/lib/backup/jobs.server");
  const read = (on: boolean, sql: string) => on ? withDb((db) => db.query<{ n: string }>(sql)).then((rows) => Number(rows[0]?.n) || 0, () => 0) : Promise.resolve(0);
  const [db, mega] = await Promise.all([
    read(form.database, "select pg_database_size(current_database())::text as n"),
    read(form.mega, "select coalesce(sum(bytes), 0)::text as n from mega_entries where kind = 'file' and status = 'ok'"),
  ]);
  return { db, mega };
}

function renderEnv(map: Record<string, string>): string {
  return Object.entries(map).map(([key, value]) => `${key}=${JSON.stringify(value)}`).join("\n") + "\n";
}
