import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql, withTransaction, type Sql } from "@/lib/db";
import { assertActive, assertAdmin } from "@/lib/social/access";
import { isUniqueViolation } from "@/lib/social/sql-error";
import { priceOf } from "@/lib/social/prices";
import {
  agentPortOk,
  diskNameOk,
  entryName,
  hostOk,
  MEGA_CHUNK,
  MEGA_DAYS,
  MEGA_PRICE,
  MEGA_QUOTA,
  siteOrigin,
  sshPortOk,
  sshUserOk,
} from "@/lib/social/mega-plan";
import { AGENT_SOURCE, AGENT_VERSION } from "@/lib/social/mega-agent-source";
import { puttyScript } from "@/lib/social/mega-install";
import { MEGA_GIB, megaCapacityOrder } from "@/lib/social/mega-capacity";
import { megaBrowserOrigin } from "@/lib/social/mega-browser-origins";
import type { MegaTls } from "@/lib/social/mega-tls.server";
import { isMusicFile } from "@/lib/music/tags";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type MegaOffer = {
  active: boolean;
  until: string | null;
  price: number;
  days: number;
  verified: boolean;
  quota: number;
  used: number;
};

export type MegaEntry = {
  id: string;
  name: string;
  kind: "file" | "folder";
  bytes: number;
  mime: string;
  createdAt: string;
  server: string;
};

export type MegaView = MegaOffer & {
  ready: boolean;
  diskName: string;
  folderId: string | null;
  crumbs: { id: string; name: string }[];
  entries: MegaEntry[];
};

export type MegaNodePublic = {
  id: string;
  name: string;
  host: string;
  sshPort: number;
  sshUser: string;
  diskName: string;
  agentPort: number;
  status: "new" | "ready" | "error";
  detail: string;
  used: number;
  subscribers: number;
  domain: string | null;
  domainStatus: "none" | "pending" | "ok" | "mismatch";
  domainDetail: string;
  domainCheckedAt: string | null;
  tlsMode: MegaTls["tlsMode"];
  agentVersion: number;
  certExpiresAt: string | null;
  total: number | null;
  free: number | null;
  reserved: number | null;
  floor: number | null;
  floorOverride: number | null;
  healthAt: string | null;
};

type NodeLink = MegaTls & {
  id: string;
  host: string;
  port: number;
  token: string;
  diskName: string;
  status: string;
  directDomain: string | null;
};

type LinkRow = {
  id: string;
  host: string;
  agent_port: number;
  agent_token: string;
  disk_name: string;
  status: string;
  tls_mode: MegaTls["tlsMode"];
  agent_version: number;
  tls_domain: string | null;
  domain: string | null;
  domain_status: MegaNodePublic["domainStatus"];
  cert_pem: string | null;
  cert_fingerprint: string | null;
};

function nodeLink(row: LinkRow): NodeLink {
  let token = "";
  try {
    token = openSeal(row.agent_token);
  } catch {
    /* An unreadable token keeps the node offline until credentials are repaired. */
  }
  return {
    id: row.id, host: row.host, port: Number(row.agent_port), diskName: row.disk_name, token,
    status: row.status, tlsMode: row.tls_mode, agentVersion: row.agent_version,
    domain: row.tls_domain, certPem: row.cert_pem, fingerprint: row.cert_fingerprint,
    directDomain: row.domain_status === "ok" && row.domain === row.tls_domain ? row.domain : null,
  };
}

function serverCrypto(): typeof import("node:crypto") {
  const builtin = process.getBuiltinModule?.("node:crypto");
  if (builtin) return builtin;
  const load = new Function("return typeof require === 'function' ? require : null") as () =>
    | ((id: string) => typeof import("node:crypto"))
    | null;
  const req = load();
  if (!req) throw new Error("Шифрование доступно только на сервере");
  return req("node:crypto");
}

function sealKey(): Buffer {
  const secret = process.env.BETTER_AUTH_SECRET?.trim() || "vvvion-mega-local";
  return serverCrypto().createHash("sha256").update(secret).digest();
}

function seal(plain: string): string {
  const { createCipheriv, randomBytes } = serverCrypto();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", sealKey(), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, data]).toString("base64");
}

function openSeal(payload: string): string {
  const raw = Buffer.from(payload, "base64");
  const iv = raw.subarray(0, 12);
  const tag = raw.subarray(12, 28);
  const data = raw.subarray(28);
  const decipher = serverCrypto().createDecipheriv("aes-256-gcm", sealKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}

export function megaKey(userId: string): string {
  return serverCrypto().createHash("sha256").update(userId).digest("hex").slice(0, 32);
}

function mimeOf(value: string): string {
  const mime = value.toLowerCase().split(";")[0]?.trim() ?? "";
  if (!mime || mime.length > 120 || /[^\w.+/-]/.test(mime)) return "application/octet-stream";
  return mime;
}

function asStatus(value: string): MegaNodePublic["status"] {
  return value === "ready" || value === "new" ? value : "error";
}

async function verified(userId: string): Promise<boolean> {
  const sql = await getSql();
  const rows = await sql<{ ok: boolean | null }>`select "emailVerified" as ok from "user" where id = ${userId}`;
  return Boolean(rows[0]?.ok);
}

async function ensureNode(userId: string): Promise<void> {
  const sql = await getSql();
  await sql`
    update mega_grants g
    set node_id = (
      select n.id from mega_nodes n
      where n.status = 'ready'
      order by n.used_bytes asc, n.created_at asc
      limit 1
    )
    where g.user_id = ${userId}
      and g.node_id is null
      and exists (select 1 from mega_nodes where status = 'ready')
  `;
}

async function linkOf(userId: string): Promise<NodeLink | null> {
  const sql = await getSql();
  const rows = await sql<LinkRow>`
    select n.* from mega_grants g join mega_nodes n on n.id = g.node_id
    where g.user_id = ${userId}
  `;
  return rows[0] ? nodeLink(rows[0]) : null;
}

async function linkForFile(userId: string, fileId: string): Promise<NodeLink | null> {
  const sql = await getSql();
  const rows = await sql<LinkRow>`
    select n.* from mega_entries e join mega_nodes n on n.id = e.node_id
    where e.id = ${fileId} and e.user_id = ${userId}
  `;
  return rows[0] ? nodeLink(rows[0]) : linkOf(userId);
}

async function uploadCandidates(size: number) {
  const sql = await getSql();
  type Capacity = LinkRow & {
    used_bytes: number | string; free_bytes: number | string | null; floor_bytes: number | string | null;
    reserved_bytes: number | string | null; fresh: boolean | null;
  };
  const ready = () => sql<Capacity>`select *, (health_at > now() - interval '1 minute') as fresh
    from mega_nodes where status = 'ready' and (install_until is null or install_until < now()) order by created_at`;
  let rows = await ready();
  const stale = rows.filter((row) => row.agent_version > 0 && !row.fresh);
  if (stale.length) {
    await Promise.all(stale.map((row) => refreshUsed(nodeLink(row))));
    rows = await ready();
  }
  return megaCapacityOrder(rows.map((row) => ({
    link: nodeLink(row), agentVersion: row.agent_version, fresh: Boolean(row.fresh), used: Number(row.used_bytes),
    free: row.free_bytes === null ? null : Number(row.free_bytes),
    reserved: row.reserved_bytes === null ? null : Number(row.reserved_bytes),
    floor: row.floor_bytes === null ? null : Number(row.floor_bytes),
  })), size).map((candidate) => candidate.link);
}

async function offerOf(userId: string): Promise<MegaOffer & { ready: boolean; diskName: string }> {
  const sql = await getSql();
  const rows = await sql<{ until_at: string | null }>`
    select until_at::text as until_at from mega_grants where user_id = ${userId}
  `;
  const until = rows[0]?.until_at ?? null;
  const active = until ? new Date(until).getTime() > Date.now() : false;
  const usedRows = await sql<{ n: number | string }>`
    select coalesce(sum(bytes), 0)::float8 as n
    from mega_entries
    where user_id = ${userId} and kind = 'file' and status = 'ok'
  `;
  const readyRows = await sql<{ ok: number }>`select 1 as ok from mega_nodes where status = 'ready' limit 1`;
  return {
    active,
    until,
    price: await priceOf("mega", MEGA_PRICE),
    days: MEGA_DAYS,
    verified: await verified(userId),
    quota: MEGA_QUOTA,
    used: Number(usedRows[0]?.n ?? 0),
    ready: Boolean(readyRows[0]),
    diskName: "",
  };
}

async function parentKey(userId: string, folder: string | null): Promise<string> {
  if (!folder) return "";
  const sql = await getSql();
  const rows = await sql<{ id: string }>`
    select id from mega_entries
    where id = ${folder} and user_id = ${userId} and kind = 'folder' and status = 'ok'
  `;
  if (!rows[0]) throw new Error("Папка не найдена");
  return folder;
}

async function sweepExpired(): Promise<void> {
  const sql = await getSql();
  let rows: { id: string; user_id: string }[] = [];
  try {
    rows = await sql<{ id: string; user_id: string }>`
      select id, user_id from mega_entries
      where kind = 'file' and status = 'ok' and expires_at is not null and expires_at <= now()
      limit 24
    `;
  } catch {
    return;
  }
  const grouped = new Map<string, string[]>();
  for (const row of rows) {
    const list = grouped.get(row.user_id) ?? [];
    list.push(row.id);
    grouped.set(row.user_id, list);
  }
  for (const [userId, ids] of grouped) {
    const links = new Map<string, NodeLink>();
    for (const id of ids) {
      const link = await linkForFile(userId, id);
      if (link?.status === "ready") {
        links.set(link.id, link);
        try {
          await dropRemote(link, userId, [id]);
        } catch {
          /* the row still leaves the list */
        }
      }
      await sql`delete from mega_entries where id = ${id} and user_id = ${userId}`;
    }
    for (const link of links.values()) {
      try {
        await refreshUsed(link);
      } catch {
        /* quota catches up on the next visit */
      }
    }
  }
}

async function readView(userId: string, folder: string | null): Promise<MegaView> {
  await sweepExpired();
  await ensureNode(userId);
  const sql = await getSql();
  const expired = await sql<{ id: string }>`select id from mega_entries
    where user_id = ${userId} and status = 'up' and created_at < now() - interval '24 hours' limit 8`;
  for (const { id } of expired) await cancelMegaUpload(userId, id).catch(() => undefined);
  const key = await parentKey(userId, folder);
  const offer = await offerOf(userId);
  const crumbs = folder
    ? await sql<{ id: string; name: string }>`
        with recursive up as (
          select id, parent_id, name, 0 as depth
          from mega_entries
          where id = ${folder} and user_id = ${userId} and kind = 'folder'
          union all
          select e.id, e.parent_id, e.name, up.depth + 1
          from mega_entries e
          join up on e.id = up.parent_id
          where up.depth < 24
        )
        select id, name from up order by depth desc
      `
    : [];
  const entries = await sql<{ id: string; name: string; kind: string; bytes: number | string; mime: string; created_at: string; server: string | null }>`
    select e.id, e.name, e.kind, e.bytes, e.mime, e.created_at::text as created_at, n.name as server
    from mega_entries e
    left join mega_nodes n on n.id = e.node_id
    where e.user_id = ${userId} and coalesce(e.parent_id, '') = ${key} and e.status = 'ok'
      and (e.expires_at is null or e.expires_at > now())
    order by e.kind desc, lower(e.name)
  `;
  return {
    ...offer,
    folderId: folder,
    crumbs,
    entries: entries
      .filter((row) => row.kind === "file" || row.kind === "folder")
      .map((row) => ({
        id: row.id,
        name: row.name,
        kind: row.kind as "file" | "folder",
        bytes: Number(row.bytes) || 0,
        mime: row.mime,
        createdAt: row.created_at,
        server: row.server || "",
      })),
  };
}

function folderOf(input: unknown): string | null {
  if (!input || typeof input !== "object") return null;
  const raw = (input as { folder?: unknown }).folder;
  if (raw == null || raw === "") return null;
  if (typeof raw !== "string" || !UUID.test(raw)) throw new Error("Папка не найдена");
  return raw;
}

export async function readMegaOffer(userId: string): Promise<{ active: boolean; until: string | null }> { const { active, until } = await offerOf(userId); return { active, until }; }

export const getMegaOffer = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<MegaOffer> => {
    await assertActive(context.userId);
    const view = await offerOf(context.userId);
    return {
      active: view.active,
      until: view.until,
      price: view.price,
      days: view.days,
      verified: view.verified,
      quota: view.quota,
      used: view.used,
    };
  });

export const getMega = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(folderOf)
  .handler(async ({ context, data }): Promise<MegaView> => {
    await assertActive(context.userId);
    return readView(context.userId, data);
  });

export async function purchaseMega(userId: string, idem?: string): Promise<MegaOffer> {
  if (!(await verified(userId))) throw new Error("Сначала подтвердите почту в профиле");
  const price = await priceOf("mega", MEGA_PRICE);
  const sql = await getSql();
  await sql`
    insert into wallets (user_id, balance, last_grant_at)
    values (${userId}, 1000, now())
    on conflict (user_id) do nothing
  `;
  const id = idem ? `mega-${idem}` : `mega-${crypto.randomUUID()}`;
  if (idem) {
    const prev = await sql<{ id: string }>`select id from wallet_transfers where id = ${id}`;
    if (prev.length) return offerOf(userId);
  }
  let done: { id: string }[];
  try {
    done = await sql<{ id: string }>`
      with debit as (
        update wallets
        set balance = balance - ${price}
        where user_id = ${userId} and balance >= ${price}
        returning user_id
      ),
      opened as (
        insert into mega_grants (user_id, until_at, updated_at)
        select user_id, now() + interval '30 days', now()
        from debit
        on conflict (user_id) do update
          set until_at = greatest(mega_grants.until_at, now()) + interval '30 days',
              updated_at = now()
        returning user_id
      )
      insert into wallet_transfers (id, from_id, to_id, amount, note)
      select ${id}, ${userId}, null, ${price}, 'Мегадиск'
      where exists (select 1 from opened)
      returning id
    `;
  } catch (err) {
    if (idem && isUniqueViolation(err)) return offerOf(userId);
    throw err;
  }
  if (!done.length) throw new Error(`Нужно ${price} вублей`);
  await ensureNode(userId);
  void import("@/lib/social/push.server")
    .then((mod) =>
      mod.pushNotice(userId, "money", {
        id: `shop:${id}`,
        title: "Покупка оформлена",
        body: "Мегадиск на 30 дней",
        url: "/c/shop",
      }),
    )
    .catch(() => undefined);
  return offerOf(userId);
}

export const buyMega = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<MegaOffer> => {
    await assertActive(context.userId);
    return purchaseMega(context.userId);
  });

export async function createMegaFolderForUser(userId: string, name: string, parent: string | null) {
  await assertActive(userId);
  name = entryName(name);
  const offer = await offerOf(userId);
  if (!offer.active) throw new Error("Подписка на мегадиск не действует");
  const key = await parentKey(userId, parent);
  const sql = await getSql();
  const id = crypto.randomUUID();
  try {
    await sql`
      insert into mega_entries (id, user_id, parent_id, name, kind, status)
      values (${id}, ${userId}, ${key || null}, ${name}, 'folder', 'ok')
    `;
  } catch (error) {
    const text = error instanceof Error ? error.message : "";
    if (/unique|duplicate|mega_entries_slot/i.test(text)) throw new Error("Такое имя уже есть");
    throw new Error("Папка не создалась");
  }
  return { id, name, storage: "mega" as const, created: true };
}

export const makeMegaFolder = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const folder = folderOf(input);
    const raw = input && typeof input === "object" ? (input as { name?: unknown }).name : "";
    return { folder, name: entryName(typeof raw === "string" ? raw : "") };
  })
  .handler(async ({ context, data }): Promise<MegaView> => {
    await assertActive(context.userId);
    await createMegaFolderForUser(context.userId, data.name, data.folder);
    return readView(context.userId, data.folder);
  });

async function filesUnder(userId: string, id: string): Promise<string[]> {
  const sql = await getSql();
  const rows = await sql<{ id: string }>`
    with recursive tree as (
      select id, kind from mega_entries where id = ${id} and user_id = ${userId}
      union all
      select e.id, e.kind from mega_entries e join tree t on e.parent_id = t.id
    )
    select id from tree where kind = 'file'
  `;
  return rows.map((row) => row.id);
}

async function pause(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function callAgent(link: NodeLink, method: string, path: string, body?: Uint8Array | ReadableStream<Uint8Array>, extra?: Record<string, string>, length?: number, timeoutMs?: number, idleMs?: number, transaction?: Sql): Promise<Response> {
  if (!link.token || !hostOk(link.host) || !agentPortOk(link.port)) throw new Error("Диск сейчас не отвечает");
  const streaming = method === "GET" && path.startsWith("/blob/");
  const tries = streaming || path === "/health" || (body && !(body instanceof Uint8Array)) ? 1 : 2;
  const { requestMegaAgent, CERT_ERROR } = await import("@/lib/social/mega-tls.server");
  let last = "Диск не ответил";
  for (let attempt = 0; attempt < tries; attempt += 1) {
    const ctrl = new AbortController();
    const budget = timeoutMs ?? (streaming ? 15 * 60_000 : 18_000);
    const total = setTimeout(() => ctrl.abort(), budget);
    let idle: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const stop = () => {
      if (stopped) return;
      stopped = true;
      clearTimeout(total);
      if (idle) clearTimeout(idle);
    };
    ctrl.signal.addEventListener("abort", stop, { once: true });
    const bump = () => {
      if (!streaming) return;
      if (idle) clearTimeout(idle);
      idle = setTimeout(() => ctrl.abort(), idleMs ?? 45_000);
    };
    bump();
    try {
      const headers = new Headers({ Authorization: `Bearer ${link.token}`, ...extra });
      if (body) headers.set("content-length", String(body instanceof Uint8Array ? body.byteLength : length || 0));
      const res = await requestMegaAgent(link, method, path, headers, ctrl.signal, body);
      if (!streaming || !res.body) {
        stop();
        return res;
      }
      const reader = res.body.getReader();
      const stream = new ReadableStream<Uint8Array>({
        async pull(controller) {
          try {
            const step = await reader.read();
            bump();
            if (step.done) {
              stop();
              controller.close();
              return;
            }
            controller.enqueue(step.value);
          } catch (error) {
            stop();
            controller.error(error);
          }
        },
        cancel(reason) {
          stop();
          void reader.cancel(reason);
        },
      });
      return new Response(stream, { status: res.status, statusText: res.statusText, headers: res.headers });
    } catch (error) {
      stop();
      if (error instanceof Error && error.message === CERT_ERROR) {
        const sql = transaction ?? await getSql();
        await sql`update mega_nodes set status = 'error', detail = ${CERT_ERROR}
          where id = ${link.id} and cert_fingerprint is not distinct from ${link.fingerprint}`;
        throw error;
      }
      last = "Диск не ответил";
      if (attempt + 1 >= tries) break;
      await pause(350 * (attempt + 1));
    }
  }
  throw new Error(last);
}

type AgentHealth = {
  ok?: boolean; used?: number; ours?: number; total?: number; free?: number; reserved?: number;
  floor?: number; agent_version?: number; cert_expires_at?: number;
};

async function readHealth(link: NodeLink, candidate = false): Promise<AgentHealth> {
  const response = candidate
    ? await (await import("@/lib/social/mega-tls.server")).requestMegaAgent(
      link, "GET", "/health", new Headers({ Authorization: `Bearer ${link.token}` }), AbortSignal.timeout(8_000),
    )
    : await callAgent(link, "GET", "/health", undefined, undefined, undefined, 8_000);
  const health = (await response.json().catch(() => null)) as AgentHealth | null;
  if (!response.ok || !health?.ok || (link.agentVersion > 0 && (
    health.agent_version !== link.agentVersion ||
    [health.ours, health.total, health.free, health.reserved, health.floor, health.cert_expires_at]
      .some((n) => !Number.isSafeInteger(n) || Number(n) < 0)
  ))) throw new Error("Узел не подтвердил состояние");
  return health;
}

async function recordHealth(link: NodeLink, health: AgentHealth) {
  const sql = await getSql();
  const certExpires = health.cert_expires_at ? new Date(health.cert_expires_at * 1000).toISOString() : null;
  await sql`update mega_nodes set used_bytes = ${health.ours ?? health.used ?? 0},
    total_bytes = ${health.total ?? null}, free_bytes = ${health.free ?? null},
    reserved_bytes = ${health.reserved ?? null}, floor_bytes = ${health.floor ?? null},
    cert_expires_at = coalesce(${certExpires}::timestamptz, cert_expires_at), health_at = now()
    where id = ${link.id} and agent_version = ${link.agentVersion}
      and cert_fingerprint is not distinct from ${link.fingerprint}`;
}

async function refreshUsed(link: NodeLink): Promise<void> {
  try {
    await recordHealth(link, await readHealth(link));
  } catch {
    // Preserve the last measured free space and timestamp if the agent is unreachable.
  }
}

async function dropRemote(link: NodeLink, userId: string, ids: string[]): Promise<void> {
  const key = megaKey(userId);
  for (const id of ids) {
    const res = await callAgent(link, "DELETE", `/blob/${key}/${id}`);
    if (!res.ok && res.status !== 404) throw new Error("Файл с диска не ушёл");
  }
}

export async function eraseMegaFilesForMember(sql: Sql, userId: string) {
  const records = await sql<LinkRow & { entry_id: string }>`
    select n.*, e.id as entry_id
    from mega_entries e
    left join mega_grants g on g.user_id = e.user_id
    left join mega_nodes n on n.id = coalesce(e.node_id, g.node_id)
    where e.user_id = ${userId} and e.kind = 'file' order by e.id
  `;
  if (records.some((item) => !item.host || item.status !== "ready")) {
    throw new Error("Узел Megadisk недоступен. Удаление аккаунта остановлено.");
  }
  const deadline = Date.now() + 30_000;
  for (const item of records) {
    const timeout = Math.min(4000, deadline - Date.now());
    if (timeout <= 0) throw new Error("Megadisk не успел удалить все файлы. Повторите удаление.");
    const res = await callAgent(nodeLink(item), "DELETE", `/blob/${megaKey(userId)}/${item.entry_id}`,
      undefined, undefined, undefined, timeout, undefined, sql);
    await res.body?.cancel().catch(() => undefined);
    if (!res.ok && res.status !== 404) throw new Error("Не удалось удалить файлы Megadisk. Повторите удаление.");
  }
}

export const removeMega = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const folder = folderOf(input);
    const raw = input && typeof input === "object" ? (input as { id?: unknown }).id : "";
    if (typeof raw !== "string" || !UUID.test(raw)) throw new Error("Не найдено");
    return { id: raw, folder };
  })
  .handler(async ({ context, data }): Promise<MegaView> => {
    await assertActive(context.userId);
    await dropEntry(context.userId, data.id);
    return readView(context.userId, data.folder);
  });

/** A file, or a folder with everything in it. */
async function dropEntry(userId: string, entry: string) {
  const ids = await filesUnder(userId, entry);
  const links = new Map<string, NodeLink>();
  for (const id of ids) {
    const link = await linkForFile(userId, id);
    if (!link || link.status !== "ready") continue;
    links.set(link.id, link);
    await dropRemote(link, userId, [id]);
  }
  const sql = await getSql();
  await sql`delete from mega_entries where id = ${entry} and user_id = ${userId}`;
  for (const link of links.values()) await refreshUsed(link);
}

export const renameMega = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const folder = folderOf(input);
    const raw = input && typeof input === "object" ? (input as { id?: unknown; name?: unknown }) : {};
    if (typeof raw.id !== "string" || !UUID.test(raw.id)) throw new Error("Не найдено");
    return { id: raw.id, folder, name: entryName(typeof raw.name === "string" ? raw.name : "") };
  })
  .handler(async ({ context, data }): Promise<MegaView> => {
    await assertActive(context.userId);
    await renameEntry(context.userId, data.id, data.name);
    return readView(context.userId, data.folder);
  });

async function renameEntry(userId: string, id: string, name: string) {
  const sql = await getSql();
  try {
    const rows = await sql<{ id: string }>`
      update mega_entries set name = ${name}
      where id = ${id} and user_id = ${userId} and status = 'ok'
      returning id
    `;
    if (!rows[0]) throw new Error("Не найдено");
  } catch (error) {
    const text = error instanceof Error ? error.message : "";
    if (/уникаль|unique|duplicate|mega_entries_slot/i.test(text)) throw new Error("Такое имя уже есть");
    if (text === "Не найдено") throw error;
    throw new Error("Имя не сменилось");
  }
}

export const listMegaFolders = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<{ id: string; name: string }[]> => {
    await assertActive(context.userId);
    const sql = await getSql();
    const rows = await sql<{ id: string; name: string }>`
      select id, name from mega_entries
      where user_id = ${context.userId} and kind = 'folder' and status = 'ok'
      order by lower(name)
      limit 200
    `;
    return rows;
  });

export const moveMega = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const folder = folderOf(input);
    const raw = input && typeof input === "object" ? (input as { ids?: unknown; dest?: unknown }) : {};
    const ids = Array.isArray(raw.ids) ? raw.ids.filter((id): id is string => typeof id === "string" && UUID.test(id)).slice(0, 500) : [];
    if (!ids.length) throw new Error("Нечего перемещать");
    let dest: string | null = null;
    if (raw.dest != null && raw.dest !== "") {
      if (typeof raw.dest !== "string" || !UUID.test(raw.dest)) throw new Error("Папка не найдена");
      dest = raw.dest;
    }
    return { ids, folder, dest };
  })
  .handler(async ({ context, data }): Promise<MegaView> => {
    await assertActive(context.userId);
    await moveEntries(context.userId, data.ids, data.dest);
    return readView(context.userId, data.folder);
  });

/** Files and folders. A folder never goes into itself or into something inside it. */
async function moveEntries(userId: string, ids: readonly string[], dest: string | null) {
  if (dest) await parentKey(userId, dest);
  const sql = await getSql();
  if (dest) {
    const above = await sql<{ id: string }>`with recursive up as (select id, parent_id, 0 as depth from mega_entries where id = ${dest} and user_id = ${userId}
      union all select e.id, e.parent_id, up.depth + 1 from mega_entries e join up on e.id = up.parent_id where up.depth < 40) select id from up`;
    if (above.some((row) => ids.includes(row.id))) throw new Error("Папку нельзя переместить в неё саму");
  }
  for (const id of ids) {
    try {
      await sql`update mega_entries set parent_id = ${dest} where id = ${id} and user_id = ${userId} and status = 'ok'`;
    } catch (error) {
      const text = error instanceof Error ? error.message : "";
      if (/unique|duplicate|mega_entries_slot/i.test(text)) throw new Error("В этой папке уже есть такое имя");
      throw new Error("Не удалось переместить");
    }
  }
}

async function reserveOn(link: NodeLink, userId: string, id: string, size: number, sql?: Sql) {
  return callAgent(link, "POST", "/reserve", Buffer.from(JSON.stringify({ key: megaKey(userId), id, size })),
    { "content-type": "application/json" }, undefined, 5_000, undefined, sql);
}

type PendingUpload = {
  node_id: string | null; bytes: number | string; expect: number | string; agent_reserved: boolean;
  name: string; parent_id: string | null; mime: string;
};

async function pendingUpload(sql: Sql, userId: string, id: string) {
  const rows = await sql<PendingUpload>`select node_id, bytes, expect, agent_reserved, name, parent_id, mime
    from mega_entries where id = ${id} and user_id = ${userId} and kind = 'file' and status = 'up'`;
  return rows[0];
}

export async function beginMegaUpload(
  userId: string, name: string, folder: string | null, mime: string, size: number, uploadId?: string,
): Promise<string> {
  await assertActive(userId);
  if (!Number.isSafeInteger(size) || size < 1 || size > MEGA_QUOTA) throw new Error("Файл пустой или больше 2 ГБ");
  if (uploadId && !UUID.test(uploadId)) throw new Error("Неверный идентификатор загрузки");
  const id = uploadId || crypto.randomUUID();
  const clean = entryName(name);
  const type = mimeOf(mime);
  const key = (await parentKey(userId, folder)) || null;
  const candidates = await uploadCandidates(size);
  const claimed: { link?: NodeLink } = {};
  try {
    return await withTransaction(async (sql) => {
      const grant = await sql<{ active: boolean }>`
        select until_at > now() as active from mega_grants where user_id = ${userId} for update
      `;
      if (!grant[0]?.active) throw new Error("Подписка на мегадиск не действует");
      const existing = await pendingUpload(sql, userId, id);
      if (existing) {
        if (Number(existing.expect) === size && existing.name === clean && existing.parent_id === key && existing.mime === type) return id;
        throw new Error("Идентификатор уже связан с другой загрузкой");
      }
      const used = await sql<{ total: string | number }>`select coalesce(sum(case when status = 'up' then expect else bytes end), 0) as total
        from mega_entries where user_id = ${userId} and kind = 'file'
          and (status = 'ok' or created_at >= now() - interval '24 hours')`;
      if (Number(used[0]?.total ?? 0) + size > MEGA_QUOTA) throw new Error("На мегадиске не хватает места");
      const duplicate = await sql<{ id: string }>`select id from mega_entries
        where user_id = ${userId} and parent_id is not distinct from ${key}::text and name = ${clean} and status = 'ok'`;
      if (duplicate.length) throw new Error("Такое имя уже есть");
      for (const link of candidates) {
        if (link.agentVersion) {
          const reserve = await reserveOn(link, userId, id, size, sql).catch(() => null);
          const status = reserve?.status;
          await reserve?.body?.cancel().catch(() => undefined);
          if (status !== 200) continue;
          claimed.link = link;
        }
        await sql`
          insert into mega_entries (id, user_id, parent_id, name, kind, mime, bytes, expect, status, node_id, agent_reserved)
          values (${id}, ${userId}, ${key}, ${clean}, 'file', ${type}, 0, ${size}, 'up', ${link.id}, ${link.agentVersion > 0})
        `;
        if (!link.agentVersion) {
          await sql`update mega_nodes set used_bytes = used_bytes + ${size} where id = ${link.id}`;
        }
        return id;
      }
      throw new Error("На серверах мегадиска нет места для этого файла");
    });
  } catch (error) {
    if (claimed.link) {
      const sql = await getSql();
      const saved = await pendingUpload(sql, userId, id).catch(() => null);
      if (saved?.node_id !== claimed.link.id) await dropRemote(claimed.link, userId, [id]).catch(() => undefined);
    }
    throw error;
  }
}

function chunkBudget(bytes: number) {
  return Math.min(120_000, Math.max(25_000, Math.ceil(bytes / 16_384) * 1000));
}

async function remoteUploadSize(link: NodeLink, userId: string, id: string, transaction?: Sql): Promise<number> {
  const head = await callAgent(link, "HEAD", `/blob/${megaKey(userId)}/${id}`,
    undefined, undefined, undefined, 8_000, undefined, transaction);
  if (head.status === 404) return 0;
  const received = Number(head.headers.get("content-length"));
  if (!head.ok || !Number.isSafeInteger(received) || received < 0) throw new Error("Диск не подтвердил файл");
  return received;
}

export async function uploadOffset(userId: string, id: string): Promise<number> {
  if (!UUID.test(id)) throw new Error("Файл не найден");
  const row = await pendingUpload(await getSql(), userId, id);
  if (!row) throw new Error("Загрузка прервана");
  const link = await linkForFile(userId, id);
  if (link?.agentVersion) return Math.min(Number(row.expect), await remoteUploadSize(link, userId, id));
  return Number(row.bytes) || 0;
}

async function writeUploadPart(
  userId: string, id: string, offset: number, payload: Uint8Array | ReadableStream<Uint8Array>, length: number,
): Promise<void> {
  if (!UUID.test(id) || !Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(length) || length < 1 || length > MEGA_CHUNK) {
    throw new Error("Кусок файла не принят");
  }
  const link = await linkForFile(userId, id);
  if (!link || link.status !== "ready") throw new Error("Диск сейчас не отвечает");
  const sql = await getSql();
  const row = await pendingUpload(sql, userId, id);
  if (!row) throw new Error("Загрузка прервана");
  const expect = Number(row.expect);
  if (offset + length > expect) throw new Error("Кусок не на месте");
  if (!link.agentVersion) {
    const have = Number(row.bytes);
    if (offset + length <= have) return;
    if (offset !== have) throw new Error("Кусок не на месте");
  } else if (!row.agent_reserved) {
    // Old sessions may still have partially written data after an agent upgrade.
    await withTransaction(async (tx) => {
      const current = await tx<{ agent_reserved: boolean }>`
        select agent_reserved from mega_entries where id = ${id} and user_id = ${userId} and status = 'up' for update
      `;
      if (!current[0]) throw new Error("Загрузка прервана");
      if (current[0].agent_reserved) return;
      const reserve = await reserveOn(link, userId, id, expect, tx);
      await reserve.body?.cancel().catch(() => undefined);
      if (!reserve.ok) throw new Error("На сервере диска нет места");
      await tx`update mega_entries set agent_reserved = true where id = ${id} and user_id = ${userId}`;
    });
  }
  const res = await callAgent(link, "PUT", `/blob/${megaKey(userId)}/${id}`, payload,
    { "X-Offset": String(offset) }, length, chunkBudget(length));
  await res.body?.cancel().catch(() => undefined);
  if (res.status === 507) throw new Error("На сервере диска нет места");
  if (!res.ok) throw new Error("Диск не принял кусок");
  const saved = await sql<{ id: string }>`
    update mega_entries set bytes = greatest(bytes, ${offset + length})
    where id = ${id} and user_id = ${userId} and status = 'up' returning id
  `;
  if (!saved[0]) throw new Error("Загрузка прервана");
}

export function writeMegaChunk(userId: string, id: string, offset: number, bytes: Uint8Array): Promise<void> {
  return writeUploadPart(userId, id, offset, bytes, bytes.length);
}

export function writeMegaChunkStream(userId: string, id: string, offset: number, stream: ReadableStream<Uint8Array>, length: number): Promise<void> {
  return writeUploadPart(userId, id, offset, stream, length);
}

export async function storeMegaBytes(
  userId: string,
  name: string,
  mime: string,
  bytes: Uint8Array,
  ttlSeconds = 0,
  parent: string | null = null,
  signal?: AbortSignal,
): Promise<{ id: string; name: string }> {
  signal?.throwIfAborted();
  if (bytes.byteLength < 1) throw new Error("Файл пустой");
  let label = name.trim() || "Файл";
  let id = "";
  try {
    id = await beginMegaUpload(userId, label, parent, mime, bytes.byteLength);
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (!/уже есть/i.test(message)) throw error;
    const dot = label.lastIndexOf(".");
    const ext = dot > 0 && label.length - dot <= 8 ? label.slice(dot) : "";
    const stem = (ext ? label.slice(0, label.length - ext.length) : label).trim().slice(0, 60) || "Файл";
    label = `${stem.slice(0, 70 - ext.length)} ${Math.random().toString(36).slice(2, 6)}${ext}`.trim().slice(0, 75);
    id = await beginMegaUpload(userId, label, parent, mime, bytes.byteLength);
  }
  try {
    let offset = 0;
    while (offset < bytes.byteLength) {
      signal?.throwIfAborted();
      const next = bytes.subarray(offset, Math.min(bytes.byteLength, offset + MEGA_CHUNK));
      await writeMegaChunk(userId, id, offset, next);
      offset += next.byteLength;
    }
    signal?.throwIfAborted();
    await finishMegaUpload(userId, id);
    if (ttlSeconds > 0) {
      const sql = await getSql();
      await sql`
        update mega_entries
        set expires_at = now() + (${Math.round(ttlSeconds)} * interval '1 second')
        where id = ${id} and user_id = ${userId}
      `;
    }
  } catch (error) {
    await cancelMegaUpload(userId, id).catch(() => undefined);
    throw error;
  }
  return { id, name: label };
}

export async function finishMegaUpload(userId: string, id: string): Promise<void> {
  if (!UUID.test(id)) throw new Error("Файл не найден");
  const link = await linkForFile(userId, id);
  if (!link || link.status !== "ready") throw new Error("Диск сейчас не отвечает");
  await withTransaction(async (sql) => {
    const rows = await sql<{ bytes: number | string; expect: number | string; status: string }>`
      select bytes, expect, status from mega_entries where id = ${id} and user_id = ${userId} and kind = 'file' for update
    `;
    const row = rows[0];
    if (row?.status === "ok") return;
    if (!row || (!link.agentVersion && Number(row.bytes) !== Number(row.expect))) throw new Error("Файл ещё не доехал");
    const expect = Number(row.expect);
    if (link.agentVersion) {
      const response = await callAgent(link, "POST", "/complete", Buffer.from(JSON.stringify({ key: megaKey(userId), id, size: expect })),
        { "content-type": "application/json" }, undefined, 6_000, undefined, sql);
      await response.body?.cancel().catch(() => undefined);
      if (!response.ok) throw new Error("Диск не подтвердил файл");
    } else if (await remoteUploadSize(link, userId, id, sql) !== expect) {
      throw new Error("Диск не подтвердил файл");
    }
    await sql`update mega_entries set bytes = ${expect}, status = 'ok'
      where id = ${id} and user_id = ${userId} and status = 'up'`;
  });
  await refreshUsed(link);
}

export async function cancelMegaUpload(userId: string, id: string): Promise<void> {
  if (!UUID.test(id)) return;
  const link = await linkForFile(userId, id);
  await withTransaction(async (sql) => {
    const rows = await sql<{ node_id: string | null; expect: number | string }>`
      select node_id, expect from mega_entries where id = ${id} and user_id = ${userId} and status = 'up' for update
    `;
    if (!rows[0]) return;
    if (link?.status === "ready") {
      const response = await callAgent(link, "DELETE", `/blob/${megaKey(userId)}/${id}`,
        undefined, undefined, undefined, 4_000, undefined, sql).catch(() => null);
      await response?.body?.cancel().catch(() => undefined);
    }
    await sql`delete from mega_entries where id = ${id} and user_id = ${userId} and status = 'up'`;
    if (link && !link.agentVersion && rows[0].node_id) {
      await sql`update mega_nodes set used_bytes = greatest(used_bytes - ${Number(rows[0].expect)}, 0)
        where id = ${rows[0].node_id}`;
    }
  });
  if (link?.status === "ready") await refreshUsed(link);
}

async function fileMeta(userId: string, id: string): Promise<{ name: string; mime: string; size: number; link: NodeLink }> {
  await assertActive(userId);
  if (!UUID.test(id)) throw new Error("Файл не найден");
  const sql = await getSql();
  const rows = await sql<{ name: string; mime: string; bytes: number | string; expires_at: string | null }>`
    select name, mime, bytes, expires_at::text as expires_at from mega_entries
    where id = ${id} and user_id = ${userId} and kind = 'file' and status = 'ok'
  `;
  const row = rows[0];
  if (!row) throw new Error("Файл не найден");
  const link = await linkForFile(userId, id);
  if (row.expires_at && new Date(row.expires_at).getTime() <= Date.now()) {
    if (link?.status === "ready") {
      try {
        await dropRemote(link, userId, [id]);
      } catch {
        /* the row still goes */
      }
    }
    await sql`delete from mega_entries where id = ${id} and user_id = ${userId}`;
    throw new Error("Файл не найден");
  }
  if (!link || link.status !== "ready") throw new Error("Диск сейчас не отвечает");
  return { name: row.name, mime: row.mime || "application/octet-stream", size: Number(row.bytes) || 0, link };
}

const directDns = new Map<string, { until: number; result: Promise<boolean> }>();

async function directBase(link: NodeLink | null): Promise<string | null> {
  const domain = link?.directDomain;
  if (!link || link.status !== "ready" || link.agentVersion < AGENT_VERSION || link.tlsMode !== "letsencrypt" ||
      !link.token || !domain || !agentPortOk(link.port)) return null;
  const now = Date.now();
  const key = `${domain}:${link.host}`;
  let cached = directDns.get(key);
  if (!cached || cached.until <= now) {
    if (directDns.size >= 256) directDns.clear();
    cached = { until: now + 30_000, result: domainReport(domain, link.host).then((report) => report.status === "ok") };
    directDns.set(key, cached);
  }
  return await cached.result ? `https://${domain}:${link.port}` : null;
}

export async function canUploadMegaDirect(userId: string, id: string): Promise<boolean> {
  return Boolean(await directBase(await linkForFile(userId, id)));
}

export async function megaPartUrl(userId: string, id: string, offset: number, length: number): Promise<string | null> {
  if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(length) || length < 1 || length > MEGA_CHUNK) {
    throw new Error("Кусок файла не принят");
  }
  const row = await pendingUpload(await getSql(), userId, id);
  if (!row) throw new Error("Загрузка прервана");
  if (offset + length > Number(row.expect)) throw new Error("Кусок не на месте");
  if (!row.agent_reserved) return null;
  const link = await linkForFile(userId, id);
  const base = await directBase(link);
  if (!base || !link) return null;
  const { signMegaBlob } = await import("@/lib/social/mega-direct.server");
  return signMegaBlob(base, link.token, {
    method: "PUT", path: `/blob/${megaKey(userId)}/${id}`, name: "",
    disposition: "attachment", mime: "application/octet-stream", part: { offset, length },
  });
}

export async function megaDownloadUrl(
  file: { name: string; link: NodeLink | null; ownerId: string },
  id: string, method: "GET" | "HEAD", mime: string, view: boolean,
): Promise<string | null> {
  const base = await directBase(file.link);
  if (!base || !file.link) return null;
  const [{ signMegaBlob }, { serveFile }] = await Promise.all([
    import("@/lib/social/mega-direct.server"), import("@/lib/social/file-accept"),
  ]);
  const served = serveFile(mime);
  return signMegaBlob(base, file.link.token, {
    method, path: `/blob/${megaKey(file.ownerId)}/${id}`, name: entryName(file.name),
    disposition: view && served.inline ? "inline" : "attachment", mime: served.type,
  });
}

export async function megaDownloadMeta(userId: string, id: string, shared: boolean) {
  if (shared) return shareMeta(userId, id);
  return { ...await fileMeta(userId, id), ownerId: userId };
}

export async function readMegaDownload(
  userId: string,
  id: string,
  range?: { start: number; end: number } | null,
): Promise<{ name: string; mime: string; size: number; response: Response }> {
  const meta = await fileMeta(userId, id);
  const extra: Record<string, string> = {};
  if (range) {
    extra["X-Start"] = String(range.start);
    extra["X-End"] = String(range.end);
  }
  const upstream = await callAgent(meta.link, "GET", `/blob/${megaKey(userId)}/${id}`, undefined, Object.keys(extra).length ? extra : undefined);
  if (upstream.status === 416) return { name: meta.name, mime: meta.mime, size: meta.size, response: upstream };
  if (!upstream.ok || !upstream.body) throw new Error("Файл не открылся");
  return { name: meta.name, mime: meta.mime, size: meta.size, response: upstream };
}

export async function peekMegaFile(userId: string, id: string): Promise<{ name: string; mime: string; size: number }> {
  const meta = await fileMeta(userId, id);
  return { name: meta.name, mime: meta.mime, size: meta.size };
}

export async function stampMegaHead(userId: string, id: string, bytes: Uint8Array): Promise<void> {
  if (!UUID.test(id) || bytes.length < 10 || bytes.length > MEGA_CHUNK) throw new Error("Теги не влезли");
  if (bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33) throw new Error("Теги не влезли");
  const size = ((bytes[6]! & 0x7f) << 21) | ((bytes[7]! & 0x7f) << 14) | ((bytes[8]! & 0x7f) << 7) | (bytes[9]! & 0x7f);
  if (size + 10 !== bytes.length) throw new Error("Теги не влезли");
  const meta = await fileMeta(userId, id);
  if (!isMusicFile(meta.name, meta.mime)) throw new Error("Это не музыка");
  const head = await callAgent(meta.link, "HEAD", `/blob/${megaKey(userId)}/${id}`);
  const remote = Number(head.headers.get("content-length") || 0);
  if (!head.ok || remote < bytes.length) throw new Error("Файл не открылся");
  const res = await callAgent(meta.link, "PUT", `/blob/${megaKey(userId)}/${id}`, bytes, { "X-Offset": "0", "X-Stamp": "1" });
  if (!res.ok) throw new Error("Диск не принял теги");
}

async function shareMeta(viewerId: string, id: string): Promise<{ name: string; mime: string; size: number; ownerId: string; link: NodeLink }> {
  await assertActive(viewerId);
  if (!UUID.test(id)) throw new Error("Файл не найден");
  const sql = await getSql();
  const rows = await sql<{ name: string; mime: string; bytes: number | string; user_id: string }>`
    select name, mime, bytes, user_id from mega_entries
    where id = ${id} and kind = 'file' and status = 'ok'
    limit 1
  `;
  const row = rows[0];
  if (!row) throw new Error("Файл не найден");
  if (row.user_id !== viewerId) {
    const mark = `⟦mega:${id}⟧`;
    const allowed = await sql<{ ok: number }>`
      select 1 as ok
      from room_messages m
      join room_members me on me.room_id = m.room_id and me.user_id = ${viewerId}
      where m.user_id = ${row.user_id} and (strpos(m.body, ${mark}) > 0 or m.refs @> array[${`mega:${id.toLowerCase()}`}]::text[])
      union all
      select 1
      from posts p
      where p.user_id = ${row.user_id} and strpos(p.body, ${mark}) > 0 and p.hidden_at is null
      limit 1
    `;
    if (!allowed[0]) throw new Error("Файл не найден");
  }
  const link = await linkForFile(row.user_id, id);
  if (!link || link.status !== "ready" || !link.token) throw new Error("Диск сейчас не отвечает");
  return {
    name: row.name,
    mime: row.mime || "application/octet-stream",
    size: Number(row.bytes) || 0,
    ownerId: row.user_id,
    link,
  };
}

export async function peekMegaShare(userId: string, id: string): Promise<{ name: string; mime: string; size: number }> {
  const meta = await shareMeta(userId, id);
  return { name: meta.name, mime: meta.mime, size: meta.size };
}

export async function readMegaShare(
  userId: string,
  id: string,
  range?: { start: number; end: number } | null,
): Promise<{ name: string; mime: string; size: number; response: Response }> {
  const meta = await shareMeta(userId, id);
  const extra: Record<string, string> = {};
  if (range) {
    extra["X-Start"] = String(range.start);
    extra["X-End"] = String(range.end);
  }
  const upstream = await callAgent(meta.link, "GET", `/blob/${megaKey(meta.ownerId)}/${id}`, undefined, Object.keys(extra).length ? extra : undefined);
  if (upstream.status === 416) return { name: meta.name, mime: meta.mime, size: meta.size, response: upstream };
  if (!upstream.ok || !upstream.body) throw new Error("Файл не открылся");
  return { name: meta.name, mime: meta.mime, size: meta.size, response: upstream };
}

export const listMegaFiles = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<{ id: string; name: string; mime: string; bytes: number }[]> => {
    await assertActive(context.userId);
    const sql = await getSql();
    const rows = await sql<{ id: string; name: string; mime: string; bytes: number | string }>`
      select id, name, mime, bytes from mega_entries
      where user_id = ${context.userId} and kind = 'file' and status = 'ok'
      order by created_at desc
      limit 80
    `;
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      mime: row.mime || "application/octet-stream",
      bytes: Number(row.bytes) || 0,
    }));
  });

export const readMegaCard = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const id = typeof input === "string" ? input.trim() : "";
    if (!UUID.test(id)) throw new Error("Файл не найден");
    return id;
  })
  .handler(async ({ context, data }): Promise<{ name: string; mime: string; bytes: number }> => {
    const meta = await shareMeta(context.userId, data);
    return { name: meta.name, mime: meta.mime, bytes: meta.size };
  });

const SHARE_TOKEN = /^[A-Za-z0-9_-]{16,32}$/;

export type PublicMegaEntry = {
  id: string;
  name: string;
  kind: "file" | "folder";
  mime: string;
  bytes: number;
};

export type PublicMega = {
  token: string;
  title: string;
  rootId: string;
  folderId: string;
  crumbs: { id: string; name: string }[];
  file: PublicMegaEntry | null;
  entries: PublicMegaEntry[];
};

function freshShareToken() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function shareId(input: unknown) {
  const id = typeof input === "string" ? input.trim() : "";
  if (!UUID.test(id)) throw new Error("Файл не найден");
  return id;
}

export const peekMegaLink = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(shareId)
  .handler(async ({ context, data }): Promise<string | null> => {
    await assertActive(context.userId);
    const sql = await getSql();
    const rows = await sql<{ token: string }>`
      select token from mega_shares
      where entry_id = ${data} and user_id = ${context.userId}
      limit 1
    `;
    return rows[0]?.token ?? null;
  });

export const shareMega = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(shareId)
  .handler(async ({ context, data }): Promise<{ token: string }> => {
    await assertActive(context.userId);
    return shareEntry(context.userId, data);
  });

async function shareEntry(userId: string, entry: string): Promise<{ token: string }> {
    const offer = await offerOf(userId);
    if (!offer.active) throw new Error("Подписка на мегадиск не действует");
    const sql = await getSql();
    const rows = await sql<{ id: string }>`
      select id from mega_entries
      where id = ${entry} and user_id = ${userId} and status = 'ok'
        and (expires_at is null or expires_at > now())
    `;
    if (!rows[0]) throw new Error("Файл не найден");
    const had = await sql<{ token: string }>`
      select token from mega_shares where entry_id = ${entry} and user_id = ${userId} limit 1
    `;
    if (had[0]) return { token: had[0].token };
    const token = freshShareToken();
    try {
      await sql`
        insert into mega_shares (token, user_id, entry_id)
        values (${token}, ${userId}, ${entry})
      `;
      return { token };
    } catch {
      const again = await sql<{ token: string }>`
        select token from mega_shares where entry_id = ${entry} and user_id = ${userId} limit 1
      `;
      if (again[0]) return { token: again[0].token };
      throw new Error("Ссылка не создалась");
    }
}

export const dropMegaShare = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(shareId)
  .handler(async ({ context, data }): Promise<{ ok: true }> => {
    await assertActive(context.userId);
    const sql = await getSql();
    await sql`delete from mega_shares where entry_id = ${data} and user_id = ${context.userId}`;
    return { ok: true };
  });

async function shareRoot(token: string): Promise<{ owner: string; root: string; kind: "file" | "folder"; name: string } | null> {
  if (!SHARE_TOKEN.test(token)) return null;
  const sql = await getSql();
  const rows = await sql<{ user_id: string; entry_id: string; kind: string; name: string }>`
    select s.user_id, s.entry_id, e.kind, e.name
    from mega_shares s
    join mega_entries e on e.id = s.entry_id and e.user_id = s.user_id
    where s.token = ${token} and e.status = 'ok'
      and (e.expires_at is null or e.expires_at > now())
    limit 1
  `;
  const row = rows[0];
  if (!row || (row.kind !== "file" && row.kind !== "folder")) return null;
  return { owner: row.user_id, root: row.entry_id, kind: row.kind, name: row.name };
}

async function insideShare(owner: string, root: string, target: string): Promise<boolean> {
  if (!UUID.test(target)) return false;
  if (target === root) return true;
  const sql = await getSql();
  const rows = await sql<{ id: string }>`
    with recursive chain as (
      select id, parent_id, 0 as depth from mega_entries
      where id = ${target} and user_id = ${owner} and status = 'ok'
      union all
      select e.id, e.parent_id, c.depth + 1
      from mega_entries e
      join chain c on e.id = c.parent_id
      where e.user_id = ${owner} and c.id <> ${root} and c.depth < 40
    )
    select id from chain where id = ${root} limit 1
  `;
  return Boolean(rows[0]);
}

function publicEntry(row: { id: string; name: string; kind: string; mime: string; bytes: number | string }): PublicMegaEntry {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind === "folder" ? "folder" : "file",
    mime: row.mime || "",
    bytes: Number(row.bytes) || 0,
  };
}

export const readPublicMega = createServerFn({ method: "GET" })
  .validator((input: unknown): { token: string; folder: string | null } => {
    const raw = input && typeof input === "object" ? (input as { token?: unknown; folder?: unknown }) : {};
    const token = typeof raw.token === "string" && SHARE_TOKEN.test(raw.token) ? raw.token : "";
    const folder = typeof raw.folder === "string" && UUID.test(raw.folder) ? raw.folder : null;
    return { token, folder };
  })
  .handler(async ({ data }): Promise<PublicMega | null> => {
    const share = await shareRoot(data.token);
    if (!share) return null;
    if (share.kind === "file") {
      const sql = await getSql();
      const rows = await sql<{ id: string; name: string; kind: string; mime: string; bytes: number | string }>`
        select id, name, kind, mime, bytes from mega_entries
        where id = ${share.root} and user_id = ${share.owner} and status = 'ok'
          and (expires_at is null or expires_at > now())
        limit 1
      `;
      const file = rows[0] ? publicEntry(rows[0]) : null;
      if (!file) return null;
      return { token: data.token, title: share.name, rootId: share.root, folderId: share.root, crumbs: [], file, entries: [] };
    }
    const folder = data.folder && (await insideShare(share.owner, share.root, data.folder)) ? data.folder : share.root;
    const sql = await getSql();
    const crumbs = await sql<{ id: string; name: string }>`
      with recursive chain as (
        select id, parent_id, name, 0 as depth from mega_entries
        where id = ${folder} and user_id = ${share.owner} and status = 'ok'
        union all
        select e.id, e.parent_id, e.name, c.depth + 1
        from mega_entries e
        join chain c on e.id = c.parent_id
        where e.user_id = ${share.owner} and c.id <> ${share.root} and c.depth < 40
      )
      select id, name from chain order by depth desc
    `;
    const kids = await sql<{ id: string; name: string; kind: string; mime: string; bytes: number | string }>`
      select id, name, kind, mime, bytes from mega_entries
      where user_id = ${share.owner} and parent_id = ${folder} and status = 'ok'
        and (expires_at is null or expires_at > now())
      order by case when kind = 'folder' then 0 else 1 end, lower(name)
    `;
    const here = crumbs[crumbs.length - 1];
    return {
      token: data.token,
      title: here?.name || share.name,
      rootId: share.root,
      folderId: folder,
      crumbs,
      file: null,
      entries: kids.map(publicEntry),
    };
  });

export async function publicMegaFileMeta(token: string, id: string) {
  const share = await shareRoot(token);
  if (!share || !UUID.test(id)) return null;
  if (!(await insideShare(share.owner, share.root, id))) return null;
  const sql = await getSql();
  const rows = await sql<{ name: string; mime: string; bytes: number | string; kind: string }>`
    select name, mime, bytes, kind from mega_entries
    where id = ${id} and user_id = ${share.owner} and status = 'ok' and kind = 'file'
      and (expires_at is null or expires_at > now())
    limit 1
  `;
  const row = rows[0];
  if (!row) return null;
  return { name: row.name, mime: row.mime || "application/octet-stream", size: Number(row.bytes) || 0,
    ownerId: share.owner, link: await linkForFile(share.owner, id) };
}

export async function publicMegaFileBody(token: string, id: string, range?: { start: number; end: number } | null): Promise<Response> {
  const share = await shareRoot(token);
  if (!share || !(await insideShare(share.owner, share.root, id))) throw new Error("Файл не найден");
  const link = await linkForFile(share.owner, id);
  if (!link || link.status !== "ready" || !link.token) throw new Error("Диск сейчас не отвечает");
  const extra: Record<string, string> = {};
  if (range) {
    extra["X-Start"] = String(range.start);
    extra["X-End"] = String(range.end);
  }
  const upstream = await callAgent(link, "GET", `/blob/${megaKey(share.owner)}/${id}`, undefined, Object.keys(extra).length ? extra : undefined, undefined, 2 * 60 * 60_000, 120_000);
  if (!upstream.ok && upstream.status !== 416) throw new Error("Файл не открылся");
  return upstream;
}

function nodeInput(input: unknown): {
  id: string | null;
  name: string;
  host: string;
  sshPort: number;
  sshUser: string;
  password: string;
  diskName: string;
  agentPort: number;
  rawDomain: string;
} {
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const id = typeof raw.id === "string" && UUID.test(raw.id) ? raw.id : null;
  if (typeof raw.id === "string" && raw.id && !id) throw new Error("Сервер не найден");
  // eslint-disable-next-line no-control-regex -- Strip forbidden control bytes from untrusted input.
  const name = typeof raw.name === "string" ? raw.name.replace(/[\u0000-\u001f]/g, "").trim().slice(0, 40) : "";
  const host = typeof raw.host === "string" ? raw.host.trim().toLowerCase() : "";
  const sshUser = typeof raw.sshUser === "string" ? raw.sshUser.trim().toLowerCase() : "root";
  const password = typeof raw.password === "string" ? raw.password : "";
  const diskName = typeof raw.diskName === "string" ? raw.diskName.trim().toLowerCase() : "";
  const sshPort = Number(raw.sshPort ?? 22);
  const agentPort = Number(raw.agentPort ?? 8742);
  if (!name) throw new Error("Нужно название");
  if (!hostOk(host)) throw new Error("Нужен IP или имя сервера");
  if (!sshUserOk(sshUser)) throw new Error("Логин SSH не похож на имя");
  if (!sshPortOk(sshPort)) throw new Error("Порт SSH не подходит. 443 и 8443 не трогаем");
  if ((!id && password.length < 1) || password.length > 200) throw new Error("Нужен пароль");
  if (!diskNameOk(diskName)) throw new Error("Имя диска: латиница, цифры и дефис");
  if (!agentPortOk(agentPort)) throw new Error("Порт диска с 1024, кроме 8443. 443 не занимаем");
  const rawDomain = typeof raw.domain === "string" ? raw.domain.trim() : "";
  if (!id && !rawDomain && raw.withoutDomain !== true) throw new Error("Введите домен или подтвердите работу через сайт");
  return { id, name, host, sshPort, sshUser, password, diskName, agentPort, rawDomain };
}

async function listNodes(): Promise<MegaNodePublic[]> {
  const sql = await getSql();
  const rows = await sql<LinkRow & {
    name: string;
    ssh_port: number;
    ssh_user: string;
    disk_name: string;
    agent_port: number;
    status: string;
    detail: string;
    used_bytes: number | string;
    subscribers: number | string;
    domain_detail: string;
    domain_checked_at: string | null;
    cert_expires_at: string | null;
    total_bytes: number | string | null;
    free_bytes: number | string | null;
    reserved_bytes: number | string | null;
    floor_bytes: number | string | null;
    floor_override_bytes: number | string | null;
    health_at: string | null;
  }>`
    select n.*, n.domain_checked_at::text as domain_checked_at, n.cert_expires_at::text as cert_expires_at,
           n.health_at::text as health_at,
           (select count(*) from mega_grants g where g.node_id = n.id) as subscribers
    from mega_nodes n
    order by n.created_at asc
  `;
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    host: row.host,
    sshPort: Number(row.ssh_port),
    sshUser: row.ssh_user,
    diskName: row.disk_name,
    agentPort: Number(row.agent_port),
    status: asStatus(row.status),
    detail: row.detail,
    used: Number(row.used_bytes) || 0,
    subscribers: Number(row.subscribers) || 0,
    domain: row.domain, domainStatus: row.domain_status, domainDetail: row.domain_detail,
    domainCheckedAt: row.domain_checked_at, tlsMode: row.tls_mode, agentVersion: row.agent_version,
    certExpiresAt: row.cert_expires_at, healthAt: row.health_at,
    total: row.total_bytes === null ? null : Number(row.total_bytes),
    free: row.free_bytes === null ? null : Number(row.free_bytes),
    reserved: row.reserved_bytes === null ? null : Number(row.reserved_bytes),
    floor: row.floor_bytes === null ? null : Number(row.floor_bytes),
    floorOverride: row.floor_override_bytes === null ? null : Number(row.floor_override_bytes),
  }));
}

export const listMegaNodes = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    await assertAdmin(context.userId);
    return listNodes();
  });

async function domainReport(domain: string, host: string) {
  const { checkMegaDns } = await import("@/lib/social/mega-domain.server");
  try {
    return await checkMegaDns(domain, host);
  } catch (error) {
    return { status: "mismatch" as const, detail: error instanceof Error && /^DNS указывает|^Для домена/.test(error.message)
      ? error.message : "Проверка DNS недоступна. Повторите позже." };
  }
}

export const saveMegaNode = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(nodeInput)
  .handler(async ({ context, data }) => {
    await assertAdmin(context.userId);
    const { normalizeMegaDomain } = await import("@/lib/social/mega-domain.server");
    const domain = data.rawDomain ? normalizeMegaDomain(data.rawDomain, process.env.MEGA_DOMAIN_SUFFIX) : null;
    const report = domain ? await domainReport(domain, data.host) : { status: "none", detail: "" };
    const sql = await getSql();
    try {
      if (data.id) {
        const saved = await sql<{ id: string }>`
          update mega_nodes n set name = ${data.name}, host = ${data.host}, ssh_port = ${data.sshPort},
            ssh_user = ${data.sshUser}, ssh_secret = coalesce(${data.password ? seal(data.password) : null}, n.ssh_secret),
            disk_name = ${data.diskName}, agent_port = ${data.agentPort},
            domain = ${domain}, domain_status = ${report.status}, domain_detail = ${report.detail},
            domain_checked_at = case when ${domain}::text is null then null else now() end,
            status = case when n.host != ${data.host} or n.agent_port != ${data.agentPort} or n.disk_name != ${data.diskName} then 'new' else n.status end,
            ssh_host_key = case when n.host != ${data.host} or n.ssh_port != ${data.sshPort} then '' else n.ssh_host_key end
          where id = ${data.id} and (install_until is null or install_until < now())
            and ((n.host = ${data.host} and n.agent_port = ${data.agentPort} and n.disk_name = ${data.diskName})
                 or not exists (select 1 from mega_entries e where e.node_id = n.id))
          returning id
        `;
        if (!saved[0]) throw new Error("Нельзя переназначить диск с файлами или изменить узел во время обновления");
      } else {
        await sql`
          insert into mega_nodes (id, name, host, ssh_port, ssh_user, ssh_secret, disk_name, agent_port, agent_token, status, detail,
             domain, domain_status, domain_detail, domain_checked_at)
          values (${crypto.randomUUID()}, ${data.name}, ${data.host}, ${data.sshPort}, ${data.sshUser}, ${seal(data.password)},
            ${data.diskName}, ${data.agentPort}, ${seal(serverCrypto().randomBytes(24).toString("hex"))},
            'new', 'Ещё не поставлен', ${domain}, ${report.status}, ${report.detail},
            case when ${domain}::text is null then null else now() end)
        `;
      }
    } catch (error) {
      if (isUniqueViolation(error)) throw new Error("Такой домен или сервер уже зарегистрирован");
      throw error;
    }
    const changed = data.id && domain && report.status === "ok"
      ? await sql<{ id: string }>`
          select id from mega_nodes where id = ${data.id} and status = 'ready'
            and domain = ${domain} and tls_domain is distinct from domain and ssh_host_key != ''
        ` : [];
    if (data.id && changed.length) await applyNodeAgent(data.id, false, true);
    return listNodes();
  });

async function secretOf(id: string) {
  const sql = await getSql();
  const rows = await sql<LinkRow & {
    ssh_port: number; ssh_user: string; ssh_secret: string; ssh_host_key: string;
    floor_override_bytes: number | string | null;
  }>`select * from mega_nodes where id = ${id}`;
  const row = rows[0];
  if (!row) throw new Error("Сервер не найден");
  try {
    return {
      ...nodeLink(row), sshPort: Number(row.ssh_port), sshUser: row.ssh_user, password: openSeal(row.ssh_secret),
      agentPort: Number(row.agent_port), hostKey: row.ssh_host_key || "", requestedDomain: row.domain,
      floor: Number(row.floor_override_bytes) || 0,
    };
  } catch {
    throw new Error("Пароль не прочитался. Добавьте сервер заново");
  }
}

function nodeId(input: unknown) {
  if (typeof input !== "string" || !UUID.test(input)) throw new Error("Сервер не найден");
  return input;
}

async function applyNodeAgent(id: string, rotate: boolean, replace: boolean): Promise<void> {
  const sql = await getSql();
  const locked = await sql<{ id: string }>`
    update mega_nodes set install_until = now() + interval '6 minutes'
    where id = ${id} and (install_until is null or install_until < now()) returning id
  `;
  if (!locked[0]) throw new Error("Этот узел уже обновляется или удалён");
  try {
    const node = await secretOf(id);
    if (!node.password) throw new Error("Добавьте SSH-доступ в настройках узла");
    if (!node.token) throw new Error("Ключ узла не прочитался");
    if (rotate && node.status === "new") throw new Error("Сначала установите агент");
    const report = node.requestedDomain ? await domainReport(node.requestedDomain, node.host) : null;
    if (report) await sql`update mega_nodes set domain_status = ${report.status}, domain_detail = ${report.detail},
      domain_checked_at = now() where id = ${id}`;
    const token = rotate ? serverCrypto().randomBytes(24).toString("hex") : node.token;
    const { installAgent } = await import("@/lib/social/mega-ssh.server");
    await installAgent({
      host: node.host, port: node.sshPort, username: node.sshUser, password: node.password,
      disk: node.diskName, agentPort: node.agentPort, token, hostKey: node.hostKey,
    }, { domain: report?.status === "ok" ? node.requestedDomain : null, floor: node.floor, replace },
    async (info) => {
      const link = { ...node, ...info, token };
      let health = await readHealth(link, true);
      const expectedFloor = node.floor || Math.max(5 * MEGA_GIB, Math.floor(Number(health.total) / 10));
      if (health.floor !== expectedFloor) {
        const { requestMegaAgent } = await import("@/lib/social/mega-tls.server");
        const body = Buffer.from(JSON.stringify({ floor: node.floor }));
        const response = await requestMegaAgent(link, "POST", "/floor", new Headers({
          Authorization: `Bearer ${token}`, "content-type": "application/json", "content-length": String(body.length),
        }), AbortSignal.timeout(5_000), body);
        await response.body?.cancel().catch(() => undefined);
        if (!response.ok) throw new Error("Агент не подтвердил запас места");
        health = await readHealth(link, true);
        if (health.floor !== expectedFloor) throw new Error("Агент не подтвердил запас места");
      }
      await sql`update mega_nodes set status = 'ready',
        detail = ${info.detail || "Работает"}, agent_token = ${seal(token)}, tls_mode = ${info.tlsMode},
        tls_domain = ${info.domain}, cert_pem = ${info.certPem}, cert_fingerprint = ${info.fingerprint},
        cert_expires_at = ${info.expires}, agent_version = ${info.agentVersion},
        used_bytes = ${health.ours ?? 0}, total_bytes = ${health.total ?? null}, free_bytes = ${health.free ?? null},
        reserved_bytes = ${health.reserved ?? null}, floor_bytes = ${health.floor ?? null}, health_at = now()
        where id = ${id}`;
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message.slice(0, 180) : "Обновление не удалось";
    await sql`update mega_nodes set detail = ${detail} where id = ${id}`;
    throw new Error(detail);
  } finally {
    await sql`update mega_nodes set install_until = null where id = ${id}`;
  }
}

export const installMegaNode = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const value = typeof input === "object" && input ? input as { id?: unknown; replace?: unknown; rotate?: unknown } : { id: input };
    return { id: nodeId(value.id), replace: value.replace === true || value.rotate === true, rotate: value.rotate === true };
  })
  .handler(async ({ context, data }) => {
    await assertAdmin(context.userId);
    await applyNodeAgent(data.id, data.rotate, data.replace);
    return listNodes();
  });

export const checkMegaNodeDomain = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(nodeId)
  .handler(async ({ context, data }) => {
    await assertAdmin(context.userId);
    const node = await secretOf(data);
    if (node.requestedDomain) {
      const report = await domainReport(node.requestedDomain, node.host);
      const sql = await getSql();
      await sql`update mega_nodes set domain_status = ${report.status}, domain_detail = ${report.detail},
        domain_checked_at = now() where id = ${data} and domain = ${node.requestedDomain}`;
      if (report.status === "ok" && node.status === "ready" && node.hostKey && node.domain !== node.requestedDomain) {
        await applyNodeAgent(data, false, true);
      }
    }
    return listNodes();
  });

export const trustMegaHost = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const row = input && typeof input === "object" ? (input as { id?: unknown; fingerprint?: unknown }) : {};
    const id = typeof row.id === "string" ? row.id : "";
    const fingerprint = typeof row.fingerprint === "string" ? row.fingerprint.trim() : "";
    if (!UUID.test(id) || !/^SHA256:[A-Za-z0-9+/]{43}$/.test(fingerprint)) throw new Error("Отпечаток не разобран");
    return { id, fingerprint };
  })
  .handler(async ({ context, data }) => {
    await assertAdmin(context.userId);
    const node = await secretOf(data.id);
    const { peekHostKey } = await import("@/lib/social/mega-ssh.server");
    const [host] = await (await import("@/lib/security/net-guard")).lookupPublic(node.host);
    if (!host) throw new Error("Адрес не найден");
    const seen = await peekHostKey({
      host,
      port: node.sshPort,
      username: node.sshUser,
      password: node.password,
      disk: node.diskName,
      agentPort: node.agentPort,
      token: node.token,
    });
    if (seen !== data.fingerprint) throw new Error("Отпечаток сервера уже другой. Нажмите «Поставить» ещё раз");
    const sql = await getSql();
    await sql`update mega_nodes set ssh_host_key = ${seen}, detail = 'Отпечаток подтверждён. Можно ставить скрипт' where id = ${data.id}`;
    return listNodes();
  });

export const checkMegaNode = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const id = typeof input === "string" ? input : input && typeof input === "object" ? (input as { id?: unknown }).id : "";
    if (typeof id !== "string" || !UUID.test(id)) throw new Error("Сервер не найден");
    return id;
  })
  .handler(async ({ context, data }) => {
    await assertAdmin(context.userId);
    const node = await secretOf(data);
    const sql = await getSql();
    try {
      await recordHealth(node, await readHealth(node));
      await sql`update mega_nodes set status = 'ready', detail = case when status != 'ready' then 'Работает' else detail end
        where id = ${data} and (install_until is null or install_until < now())`;
    } catch (error) {
      const detail = error instanceof Error && error.message.startsWith("Сертификат") ? error.message : "Узел не отвечает";
      await sql`update mega_nodes set status = 'error', detail = ${detail}
        where id = ${data} and (install_until is null or install_until < now())`;
    }
    return listNodes();
  });

export const setMegaNodeFloor = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { id: string; floor: number | null }) => {
    const id = nodeId(input?.id);
    const floor = input.floor ?? 0;
    if (!Number.isSafeInteger(floor) || (floor !== 0 && floor < MEGA_GIB)) throw new Error("Запас должен быть не меньше 1 ГиБ");
    return { id, floor };
  })
  .handler(async ({ context, data }) => {
    await assertAdmin(context.userId);
    const node = await secretOf(data.id);
    await withTransaction(async (tx) => {
      const lock = await tx<{ id: string }>`
        select id from mega_nodes where id = ${data.id} and (install_until is null or install_until < now()) for update
      `;
      if (!lock[0]) throw new Error("Узел обновляется или удалён");
      if (node.status === "ready" && node.agentVersion) {
        const result = await callAgent(node, "POST", "/floor", Buffer.from(JSON.stringify({ floor: data.floor })),
          { "content-type": "application/json" }, undefined, 5_000, undefined, tx);
        await result.body?.cancel().catch(() => undefined);
        if (!result.ok) throw new Error("Узел не принял новый запас");
      }
      await tx`update mega_nodes set floor_override_bytes = ${data.floor || null} where id = ${data.id}`;
    });
    if (node.status === "ready" && node.agentVersion) await refreshUsed(node);
    return listNodes();
  });

export const removeMegaNode = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const id = typeof input === "string" ? input : input && typeof input === "object" ? (input as { id?: unknown }).id : "";
    if (typeof id !== "string" || !UUID.test(id)) throw new Error("Сервер не найден");
    return id;
  })
  .handler(async ({ context, data }) => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    const files = await sql<{ n: number | string }>`
      select count(*)::int as n from mega_entries where node_id = ${data} and kind = 'file'
    `;
    if (Number(files[0]?.n ?? 0) > 0) throw new Error("На этом диске ещё есть файлы");
    await sql`update mega_grants set node_id = null where node_id = ${data}`;
    await sql`delete from mega_nodes where id = ${data}`;
    return listNodes();
  });

function sha(value: string): string {
  return serverCrypto().createHash("sha256").update(value).digest("hex");
}

function joinJson(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

export const puttyMegaScript = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const raw = input && typeof input === "object" ? (input as { origin?: unknown }).origin : "";
    return { origin: siteOrigin(typeof raw === "string" ? raw : "") };
  })
  .handler(async ({ context, data }) => {
    await assertAdmin(context.userId);
    if (!megaBrowserOrigin(data.origin)) throw new Error("Откройте официальный сайт для подключения узла");
    const ticket = serverCrypto().randomBytes(24).toString("hex");
    const sql = await getSql();
    await sql`
      insert into mega_enrolls (id, token_hash, expires_at)
      values (${crypto.randomUUID()}, ${sha(ticket)}, now() + interval '30 minutes')
    `;
    return { script: puttyScript(data.origin, ticket) };
  });

async function enrollOf(ticket: string): Promise<{
  id: string;
  agent_token: string;
  disk_name: string;
  agent_port: number;
  used_at: string | null;
} | null> {
  if (!/^[a-f0-9]{32,64}$/.test(ticket)) return null;
  const sql = await getSql();
  const rows = await sql<{
    id: string;
    agent_token: string;
    disk_name: string;
    agent_port: number;
    used_at: string | null;
  }>`
    select id, agent_token, disk_name, agent_port, used_at::text as used_at
    from mega_enrolls
    where token_hash = ${sha(ticket)} and expires_at > now()
    limit 1
  `;
  return rows[0] ?? null;
}

async function issueAgent(ticket: string): Promise<Response> {
  const row = await enrollOf(ticket);
  if (!row || row.used_at) return joinJson(404, { message: "Скрипт устарел. Возьмите новый в панели." });
  const sql = await getSql();
  let sealed = row.agent_token;
  let disk = row.disk_name;
  let port = Number(row.agent_port) || 8742;
  if (!sealed || !disk) {
    const token = serverCrypto().randomBytes(24).toString("hex");
    disk = `box${token.slice(0, 6)}`;
    sealed = seal(token);
    port = 8742;
    const saved = await sql<{ agent_token: string; disk_name: string; agent_port: number }>`
      update mega_enrolls
      set agent_token = ${sealed}, disk_name = ${disk}, agent_port = ${port}
      where id = ${row.id} and used_at is null and agent_token = ''
      returning agent_token, disk_name, agent_port
    `;
    if (!saved[0]) {
      const again = await enrollOf(ticket);
      if (!again?.agent_token || !again.disk_name) return joinJson(404, { message: "Скрипт устарел. Возьмите новый в панели." });
      sealed = again.agent_token;
      disk = again.disk_name;
      port = Number(again.agent_port) || 8742;
    }
  }
  let token = "";
  try {
    token = openSeal(sealed);
  } catch {
    return joinJson(500, { message: "Скрипт не собрался" });
  }
  if (!diskNameOk(disk) || !agentPortOk(port)) return joinJson(500, { message: "Скрипт не собрался" });
  return new Response(AGENT_SOURCE, {
    status: 200,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
      "x-mega-token": token,
      "x-mega-disk": disk,
      "x-mega-port": String(port),
    },
  });
}

async function acceptMachine(request: Request): Promise<Response> {
  const body = await request.json().catch(() => null) as { ticket?: string; host?: string; port?: number; cert?: string; version?: number } | null;
  const ticket = typeof body?.ticket === "string" ? body.ticket : "";
  const host = typeof body?.host === "string" ? body.host.trim() : "";
  const port = Number(body?.port);
  const cert = typeof body?.cert === "string" ? body.cert : "";
  const { isIP } = await import("node:net");
  if (isIP(host) !== 4 || !agentPortOk(port) || body?.version !== AGENT_VERSION || cert.length > 4096 || !cert.startsWith("-----BEGIN CERTIFICATE-----")) {
    return joinJson(400, { message: "Параметры узла не подходят. Скопируйте новый скрипт в панели." });
  }
  const row = await enrollOf(ticket);
  if (!row || row.used_at || !row.agent_token || !row.disk_name) return joinJson(404, { message: "Скрипт устарел. Возьмите новый в панели." });
  if (Number(row.agent_port) !== port) return joinJson(400, { message: "Порт не совпал" });
  const id = crypto.randomUUID();
  try {
    const { certificateInfo } = await import("@/lib/social/mega-tls.server");
    const { fingerprint, expires } = certificateInfo(cert);
    const link: NodeLink = {
      id, host, port, diskName: row.disk_name, token: openSeal(row.agent_token), status: "ready",
      tlsMode: "pinned", agentVersion: AGENT_VERSION, domain: null, directDomain: null, certPem: cert, fingerprint,
    };
    const health = await readHealth(link, true);
    return withTransaction(async (sql) => {
      const taken = await sql<{ id: string }>`update mega_enrolls set used_at = now()
        where id = ${row.id} and used_at is null and expires_at > now() returning id`;
      if (!taken[0]) return joinJson(404, { message: "Скрипт устарел или уже использован" });
      await sql`
        insert into mega_nodes (id, name, host, ssh_port, ssh_user, ssh_secret, disk_name, agent_port, agent_token, status, detail,
          tls_mode, agent_version, cert_pem, cert_fingerprint, cert_expires_at, health_at,
          used_bytes, total_bytes, free_bytes, reserved_bytes, floor_bytes)
        values (${id}, 'Новый диск', ${host}, 22, 'root', ${seal("")}, ${row.disk_name}, ${port}, ${row.agent_token},
          'ready', 'Работает', 'pinned', ${AGENT_VERSION}, ${cert}, ${fingerprint}, ${expires}, now(),
          ${health.ours ?? 0}, ${health.total ?? null}, ${health.free ?? null},
          ${health.reserved ?? null}, ${health.floor ?? null})
      `;
      return joinJson(200, { ok: true, name: "Новый диск" });
    }).catch((error: unknown) => isUniqueViolation(error)
      ? joinJson(409, { message: "Такой сервер уже есть" })
      : joinJson(500, { message: "Диск не записался" }));
  } catch {
    return joinJson(400, { message: "Сайт не подтвердил HTTPS. Проверьте публичный IP и открытый порт агента." });
  }
}

export async function handleMegaJoin(request: Request): Promise<Response> {
  if (request.method === "GET") {
    const ticket = new URL(request.url).searchParams.get("ticket") || "";
    return issueAgent(ticket);
  }
  if (request.method === "POST") return acceptMachine(request);
  return joinJson(405, { message: "Метод не подходит" });
}

/** The same work for the app: the caller has checked who asks. */
export function megaDesk() {
  return { view: readView, drop: dropEntry, rename: (userId: string, id: string, name: string) => renameEntry(userId, id, entryName(name)), move: moveEntries, share: shareEntry };
}
