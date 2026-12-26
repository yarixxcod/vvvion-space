import { randomUUID } from "node:crypto";
import { auth } from "@/lib/auth/server";
import { dbSource, getSql, withTransaction, type Sql } from "@/lib/db";
import { byteRange } from "@/lib/http/byte-range";
import { OPEN_RANGE_CAP } from "@/lib/http/db-blob";
import { signedMirrorOrigin } from "@/lib/mirror-identity.server";
import { MAIN_HOST, MAIN_ORIGIN, MIRROR_HOST } from "@/lib/site-hosts";
import { circleStoryStore, drainCircleStoryObjects } from "./circle-story-store.server";
import { assertActive } from "./access";
import { STORY_READ_TIMEOUT_MS } from "./circle-story-limits";
import { STORY_LIMITS, validStoryMedia } from "./circle-story-media.server";

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const MAX_ITEMS = 240;
const STORE_LIMIT = 256 * 1024 * 1024;
const PERSON_LIMIT = 5;
const MAX_UPLOADS = 2;
const MAX_DOWNLOADS = 6;
const CHUNK_SIZE = 512 * 1024;
let activeUploads = 0;
let activeDownloads = 0;
const noStore = {
  "cache-control": "private, no-store, no-transform",
  "x-content-type-options": "nosniff",
  "cross-origin-resource-policy": "same-origin",
};

// Query parameters are positional; this fragment consists only of fixed SQL.
export const circleStoryVisibleSql = `s.storage <> 'pending' and s.expires_at > statement_timestamp() and not circle_has_block($1,s.author_id)
  and not exists(select 1 from members m where m.user_id=s.author_id and m.banned_at is not null)
  and not exists(select 1 from account_limits a where a.user_id=s.author_id and a.suspended_until > now())`;
const visibleViewer = `not circle_has_block($1,v.viewer_id)
  and not exists(select 1 from members m where m.user_id=v.viewer_id and m.banned_at is not null)
  and not exists(select 1 from account_limits a where a.user_id=v.viewer_id and a.suspended_until > now())`;

function fail(status: number, code: string) {
  return Response.json({ code }, { status, headers: noStore });
}

function success(data: unknown, status = 200) {
  return Response.json(data, { status, headers: noStore });
}

function done() {
  return new Response(null, { status: 204, headers: noStore });
}

export function circleStoryRequestOriginOk(request: Request) {
  const readOnly = request.method === "GET" || request.method === "HEAD";
  const site = request.headers.get("sec-fetch-site");
  const origin = request.headers.get("origin");
  const url = new URL(request.url);
  const mirror = signedMirrorOrigin();
  // Caddy can terminate TLS before Nitro sees it. Keep the expected Origin
  // fixed to the canonical HTTPS site even when the internal URL uses HTTP.
  // Never take an expected Origin from an unverified forwarded host/proto.
  const host = request.headers.get("host");
  const canonical = url.host === MAIN_HOST;
  if (!mirror && (url.hostname === MIRROR_HOST || (host && host.toLowerCase() !== url.host)))
    return false;
  const expected = mirror ?? (canonical ? MAIN_ORIGIN : url.origin);
  return (
    !(site && site !== "same-origin" && !(readOnly && site === "none")) &&
    (readOnly || Boolean(origin)) &&
    (!origin || origin === expected)
  );
}

async function asMember(request: Request, fn: (id: string) => Promise<Response>) {
  if (!circleStoryRequestOriginOk(request)) return fail(403, "wrong_origin");
  try {
    const user = (await auth.api.getSession({ headers: request.headers }))?.user;
    if (!user) return fail(401, "auth_required");
    try {
      await assertActive(user.id);
    } catch {
      return fail(403, "forbidden");
    }
    return await fn(user.id);
  } catch {
    return fail(503, "temporarily_unavailable");
  }
}

export function circleStoryAvatar(value: string | null): string | null {
  if (!value || value.length > 2048) return null;
  // Reuse already-stored avatar URLs; private media, SVG, data and scheme-relative input are never returned.
  if (/^\/api\/avatar\/[A-Za-z0-9_%.-]+(?:\?[A-Za-z0-9_=%&.-]+)?$/.test(value)) return value;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

type StoryRow = {
  id: string;
  author_id: string;
  name: string | null;
  image: string | null;
  mime: string;
  created_at: Date | string;
  expires_at: Date | string;
  seen: boolean;
};

async function list(userId: string) {
  const sql = await getSql();
  const rows = await sql.query<StoryRow>(
    `
    select s.id, s.author_id, u.name, u.image, s.mime, s.created_at, s.expires_at,
      (s.author_id = $1 or exists(select 1 from circle_story_views v where v.story_id=s.id and v.viewer_id=$1)) as seen
    from circle_stories s join "user" u on u.id = s.author_id
    where ${circleStoryVisibleSql}
    order by s.created_at desc, s.id desc limit ${MAX_ITEMS}
  `,
    [userId],
  );
  return success({
    viewerId: userId,
    stories: rows.map((s) => ({
      id: s.id,
      author: { id: s.author_id, name: s.name || "Участник", image: circleStoryAvatar(s.image) },
      kind: s.mime.startsWith("image/") ? "photo" : "video",
      createdAt: new Date(s.created_at).toISOString(),
      expiresAt: new Date(s.expires_at).toISOString(),
      seen: s.seen,
    })),
  });
}

class UploadError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

async function readUpload(request: Request, cap: number): Promise<Buffer> {
  const raw = request.headers.get("content-length");
  const declared = raw === null ? null : Number(raw);
  if ((raw !== null && !/^\d+$/.test(raw)) || declared === 0)
    throw new UploadError(400, "invalid_media");
  if (declared !== null && declared > cap) throw new UploadError(413, "too_large");
  if (!request.body || request.signal.aborted) throw new UploadError(400, "invalid_media");
  const data = Buffer.allocUnsafe(declared ?? cap);
  let length = 0;
  const reader = request.body.getReader();
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const cancel = () => {
    void reader.cancel().catch(() => {});
  };
  request.signal.addEventListener("abort", cancel, { once: true });
  try {
    const read = async () => {
      for (;;) {
        const part = await reader.read();
        if (part.done) break;
        const next = length + part.value.byteLength;
        if (next > cap) throw new UploadError(413, "too_large");
        if (next > data.length) throw new UploadError(400, "invalid_media");
        data.set(part.value, length);
        length = next;
      }
      if (length === 0 || request.signal.aborted || (declared !== null && length !== declared)) {
        throw new UploadError(400, "invalid_media");
      }
      return data.subarray(0, length);
    };
    return await Promise.race([
      read(),
      new Promise<never>((_, reject) => {
        timeout = setTimeout(
          () => reject(new UploadError(408, "invalid_media")),
          STORY_READ_TIMEOUT_MS,
        );
      }),
    ]);
  } finally {
    clearTimeout(timeout);
    request.signal.removeEventListener("abort", cancel);
    cancel();
    reader.releaseLock();
  }
}

async function expireStories(sql: Sql, limit: number) {
  await sql`
    with candidates as (
      select id from circle_stories
      where expires_at <= statement_timestamp() or (storage='pending' and created_at <= statement_timestamp()-interval '5 minutes')
      order by expires_at, id limit ${limit} for update skip locked
    )
    delete from circle_stories s using candidates c where s.id=c.id
  `;
}

async function publish(request: Request, userId: string) {
  const mime = request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
  if (!Object.hasOwn(STORY_LIMITS, mime)) return fail(415, "unsupported_media");
  if (activeUploads >= MAX_UPLOADS) return fail(503, "temporarily_unavailable");
  activeUploads++;
  try {
    const store = circleStoryStore();
    if (!store && dbSource !== "pglite") return fail(503, "storage_unavailable");
    const bytes = await readUpload(request, STORY_LIMITS[mime]);
    if (!validStoryMedia(mime, bytes)) return fail(422, "invalid_media");
    const id = randomUUID();
    const result = await withTransaction(async (sql) => {
      // Serialize upload decisions across replicas, never against downloads.
      await sql`select id from circle_story_write_guard where id=1 for update`;
      const [deny] = await sql<{ forbidden: boolean }>`
        select exists(select 1 from members where user_id=${userId} and banned_at is not null)
            or exists(select 1 from account_limits where user_id=${userId}
              and (suspended_until > now() or posts_until > now()))
            or exists(select 1 from circle_agent where user_id=${userId}) as forbidden`;
      if (deny.forbidden) return "forbidden";
      // Physically reap old payloads even on hosts without long-lived Nitro plugins.
      await expireStories(sql, 32);
      if (store) {
        const [objects] = await sql<{
          count: number;
        }>`select count(*)::int as count from circle_story_objects`;
        if (objects.count >= 512) return "temporarily_unavailable";
      }
      const [usage] = await sql<{ count: number; used: number; own: number }>`
        select count(*)::int as count, coalesce(sum(byte_size),0)::int as used,
          (count(*) filter (where author_id=${userId}))::int as own from circle_stories`;
      if (usage.own >= PERSON_LIMIT) return "story_limit";
      if (usage.count >= MAX_ITEMS || usage.used + bytes.length > STORE_LIMIT)
        return "temporarily_unavailable";
      const quota = await sql`
        insert into circle_story_quota(user_id, reset_at, publications)
        values (${userId}, now() + interval '24 hours', 1)
        on conflict(user_id) do update set
          publications=case when circle_story_quota.reset_at <= now() then 1 else circle_story_quota.publications + 1 end,
          reset_at=case when circle_story_quota.reset_at <= now() then excluded.reset_at else circle_story_quota.reset_at end
        where circle_story_quota.reset_at <= now() or circle_story_quota.publications < 12
        returning user_id`;
      if (!quota.length) return "story_limit";
      await sql`insert into circle_stories(id, author_id, mime, byte_size, storage)
        values (${id},${userId},${mime},${bytes.length},${store ? "pending" : "db"})`;
      if (store) await sql`insert into circle_story_objects(story_id) values (${id})`;
      else await sql`insert into circle_story_media(story_id, data) values (${id},${bytes})`;
      return null;
    });
    if (result)
      return fail(result === "forbidden" ? 403 : result === "story_limit" ? 429 : 503, result);
    if (store) {
      const sql = await getSql();
      try {
        await store.put(id, bytes);
        if (request.signal.aborted) throw new Error("Publication canceled");
        // Hold no DB connection during upload. A successfully synchronized
        // object becomes visible only when this short update commits.
        const rows = await sql`update circle_stories set storage='s3',
          created_at=statement_timestamp(), expires_at=statement_timestamp()+interval '24 hours'
          where id=${id}
          and storage='pending' and expires_at > now()
          and not exists(select 1 from members where user_id=${userId} and banned_at is not null)
          and not exists(select 1 from account_limits where user_id=${userId}
            and (posts_until > now() or suspended_until > now())) returning id`;
        if (!rows.length) throw new Error("Publication canceled");
      } catch {
        // A failed/ambiguous put may have created the object; retain registry
        // for retryable cleanup, discarding only the still-hidden reservation.
        await sql`delete from circle_stories where id=${id} and storage='pending'`.catch(
          () => undefined,
        );
        console.warn("[circle stories] object write unavailable");
        return fail(503, "storage_unavailable");
      }
    }
    return success({ id }, 201);
  } catch (e) {
    if (e instanceof UploadError) return fail(e.status, e.code);
    throw e;
  } finally {
    activeUploads--;
  }
}

async function media(request: Request, userId: string, id: string) {
  return streamCircleStoryMedia(request, id, { predicate: circleStoryVisibleSql, subject: userId });
}

// Pass only repository-owned constant SQL; request values belong in subject, never predicate.
export async function streamCircleStoryMedia(
  request: Request,
  id: string,
  access: { predicate: string; subject: string | number },
) {
  const { predicate, subject } = access;
  const sql = await getSql();
  const [row] = await sql.query<{ mime: string; byte_size: number; storage: string }>(
    `select s.mime,s.byte_size,s.storage from circle_stories s where s.id=$2 and ${predicate}`,
    [subject, id],
  );
  if (!row) return fail(404, "not_found");
  const bytes = row.byte_size;
  const range = request.headers.get("range");
  const part = byteRange(range, bytes);
  const headers = new Headers({
    ...noStore,
    "content-type": row.mime,
    "accept-ranges": "bytes",
    "content-disposition": "inline",
  });
  if (part === "bad") {
    headers.set("content-range", `bytes */${bytes}`);
    return new Response(null, { status: 416, headers });
  }
  const start = part?.start ?? 0;
  const end =
    part && /^\s*bytes=\d+-\s*$/i.test(range ?? "") && row.mime.startsWith("video/")
      ? Math.min(part.end, start + OPEN_RANGE_CAP - 1)
      : (part?.end ?? bytes - 1);
  const length = end - start + 1;
  const status = part ? 206 : 200;
  if (part) headers.set("content-range", `bytes ${start}-${end}/${bytes}`);
  headers.set("content-length", String(length));
  const store = row.storage === "s3" ? circleStoryStore() : null;
  if (row.storage === "s3" && !store) return fail(503, "storage_unavailable");
  if (request.method === "HEAD") return new Response(null, { status, headers });
  // A broad GET/Range must not materialize the full file in Node. Limit
  // concurrent streams and read just one bounded SQL slice per pull.
  if (activeDownloads >= MAX_DOWNLOADS) return fail(503, "temporarily_unavailable");
  activeDownloads++;
  let releaseHere = true;
  let position = start;
  const io = new AbortController();
  const ioSignal = AbortSignal.any([io.signal, request.signal]);
  const read = async () => {
    const size = Math.min(CHUNK_SIZE, end - position + 1);
    let data: Uint8Array | null;
    if (store) {
      data = await store.slice(id, position, size, bytes, ioSignal);
      // Object I/O can span the expiry or an access change. Verify before
      // each delivery, including the first chunk, after the asynchronous read.
      if (
        data &&
        !(
          await sql.query(`select 1 from circle_stories s where s.id=$2 and ${predicate}`, [
            subject,
            id,
          ])
        ).length
      )
        return null;
    } else {
      const [blob] = await sql.query<{ data: Uint8Array }>(
        `select substring(m.data from $3::int for $4::int) as data from circle_story_media m
          join circle_stories s on s.id=m.story_id where s.id=$2 and ${predicate}`,
        [subject, id, position + 1, size],
      );
      data = blob?.data ?? null;
    }
    if (!data || data.byteLength !== size) return null;
    position += size;
    return data;
  };
  try {
    const first = await read();
    if (!first) return fail(404, "not_found");
    if (position > end) return new Response(first as BodyInit, { status, headers });
    let closed = false;
    let timer: ReturnType<typeof setTimeout>;
    function release() {
      if (closed) return false;
      closed = true;
      clearTimeout(timer);
      request.signal.removeEventListener("abort", abort);
      activeDownloads--;
      io.abort();
      return true;
    }
    let streamController: ReadableStreamDefaultController<Uint8Array>;
    function abort() {
      if (release()) streamController.error(new Error("Media delivery canceled"));
    }
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        streamController = controller;
        controller.enqueue(first);
        request.signal.addEventListener("abort", abort, { once: true });
        timer = setTimeout(() => {
          if (release()) controller.error(new Error("Media delivery timed out"));
        }, 30_000);
        if (request.signal.aborted) abort();
      },
      async pull(controller) {
        if (closed) return;
        try {
          const chunk = await read();
          if (closed) return;
          if (!chunk) throw new Error("Media no longer available");
          controller.enqueue(chunk);
          if (position > end) {
            release();
            controller.close();
          }
        } catch (err) {
          if (release()) controller.error(err);
        }
      },
      cancel() {
        release();
      },
    });
    releaseHere = false;
    return new Response(body, { status, headers });
  } finally {
    if (releaseHere) activeDownloads--;
  }
}

async function remove(userId: string, id: string) {
  const sql = await getSql();
  const rows = await sql`delete from circle_stories where id=${id} and author_id=${userId}
      and storage <> 'pending' and expires_at > now() returning id`;
  return rows.length ? done() : fail(404, "not_found");
}

async function view(userId: string, id: string) {
  const sql = await getSql();
  // Visibility and insertion belong to the same statement. A conflict is an
  // already-counted view, not an instruction to overwrite the first timestamp.
  const [row] = await sql.query<{ found: boolean }>(
    `
    with allowed as (
      select s.id, s.author_id from circle_stories s where s.id=$2 and ${circleStoryVisibleSql}
    ), record_view as (
      insert into circle_story_views(story_id, viewer_id)
      select id,$1 from allowed where author_id <> $1
      on conflict do nothing returning story_id
    )
    select exists(select 1 from allowed) as found
  `,
    [userId, id],
  );
  return row?.found ? done() : fail(404, "not_found");
}

async function views(userId: string, id: string) {
  const sql = await getSql();
  const [row] = await sql.query<{
    count: number;
    recent: { id: string; name: string | null; image: string | null; viewedAt: string }[];
  }>(
    `
    select
      (select count(*)::int from circle_story_views v where v.story_id=s.id and ${visibleViewer}) as count,
      coalesce((select jsonb_agg(recent order by recent."viewedAt" desc, recent.id) from (
        select u.id,u.name,u.image,v.viewed_at as "viewedAt"
        from circle_story_views v join "user" u on u.id=v.viewer_id
        where v.story_id=s.id and ${visibleViewer}
        order by v.viewed_at desc,v.viewer_id limit 50
      ) recent), '[]'::jsonb) as recent
    from circle_stories s where s.id=$2 and s.author_id=$1 and s.expires_at > statement_timestamp() and s.storage <> 'pending'
  `,
    [userId, id],
  );
  return row
    ? success({
        count: row.count,
        recent: row.recent.map((r) => ({
          id: r.id,
          name: r.name || "Участник",
          image: circleStoryAvatar(r.image),
          viewedAt: new Date(r.viewedAt).toISOString(),
        })),
      })
    : fail(404, "not_found");
}

/** The same actions for someone whom the app's own API has already recognised. */
export const storiesOf = { list, publish, remove, view, views };
export const storyMediaFor = (request: Request, userId: string, storyId: string) => (UUID.test(storyId) ? media(request, userId, storyId) : Promise.resolve(fail(404, "not_found")));
export const isStoryId = (value: unknown): value is string => typeof value === "string" && UUID.test(value);

export function circleStories(request: Request) {
  return asMember(request, (id) => (request.method === "POST" ? publish(request, id) : list(id)));
}

export function circleStory(request: Request, storyId: string) {
  return asMember(request, (id) =>
    !UUID.test(storyId)
      ? Promise.resolve(fail(404, "not_found"))
      : request.method === "DELETE"
        ? remove(id, storyId)
        : media(request, id, storyId),
  );
}

export function circleStoryViews(request: Request, storyId: string) {
  return asMember(request, (id) =>
    !UUID.test(storyId)
      ? Promise.resolve(fail(404, "not_found"))
      : request.method === "POST"
        ? view(id, storyId)
        : views(id, storyId),
  );
}

/** Periodic scan only on a long-lived host. Cascade deletes payloads and views. */
export async function purgeExpiredCircleStories() {
  const sql = await getSql();
  await expireStories(sql, 64);
  await sql`delete from circle_story_quota where user_id in (
    select user_id from circle_story_quota where reset_at <= now() order by reset_at limit 128
  )`;
  const store = circleStoryStore();
  if (store) await drainCircleStoryObjects(sql, store);
}
