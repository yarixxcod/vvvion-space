import { getSql, withTransaction, type Sql } from "@/lib/db";
import { createFeedPost, filesForFeedPosts } from "@/lib/social/feed";
import { preparePostSource } from "@/lib/social/post-rich";
import { listShelfForActor } from "@/lib/books/shelf";
import { readWidgetSnapshot } from "@/lib/social/widgets.server";
import { mobileError } from "@/lib/mobile/http.server";
import { parseFragment } from "parse5";

const ID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const DB_STAMP = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}(?::?\d{2})?)$/i;
const LOCK = 193089813;
const PORTABLE_COVER = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/]+={0,2})$/;
type Cursor = { stamp: string; id: string };
type FeedRow = {
  id: string; body: string; user_id: string; created_at: string; author: string; image: string | null;
  likes: number; liked: boolean; replies: number;
};

function stamp(value: string) {
  return new Date(value).toISOString();
}

function decodeCursor(token: string): Cursor {
  if (!/^[\w-]{8,180}$/.test(token)) return mobileError(400, "Некорректный курсор");
  try {
    const row: unknown = JSON.parse(Buffer.from(token, "base64url").toString("utf8"));
    if (Array.isArray(row) && row.length === 2 && typeof row[0] === "string" && typeof row[1] === "string" &&
      DB_STAMP.test(row[0]) && Number.isFinite(Date.parse(row[0])) && ID.test(row[1])) return { stamp: row[0], id: row[1] };
  } catch { /* malformed cursor */ }
  return mobileError(400, "Некорректный курсор");
}

function encodeCursor(row: FeedRow) {
  return Buffer.from(JSON.stringify([row.created_at, row.id]), "utf8").toString("base64url");
}

function avatar(value: string | null) {
  return typeof value === "string" && /^\/api\/avatar\/[\w-]{1,128}(?:\?v=\d{6,})?$/.test(value) ? value : null;
}

function textOnly(body: string, chars: number) {
  const root = parseFragment(body.slice(0, 20_000));
  const parts: string[] = [];
  let size = 0;
  function collect(node: typeof root.childNodes[number]) {
    if (size >= chars) return;
    if ("value" in node) {
      size += node.value.length;
      parts.push(node.value);
      return;
    }
    const block = "tagName" in node && /^(?:p|br|div|h[1-6]|pre|blockquote|li|tr|hr)$/.test(node.tagName);
    if (block) parts.push("\n");
    if ("childNodes" in node && !["style", "script", "template"].includes(node.nodeName))
      for (const child of node.childNodes) collect(child);
    if (block) parts.push("\n");
  }
  for (const child of root.childNodes) collect(child);
  return parts.join("").replace(/\n{3,}/g, "\n\n").trim().slice(0, chars);
}

async function pageRows(sql: Sql, actorId: string, limit: number, cursor: Cursor | null, onlyIds?: string[]) {
  // Select the bounded page first; count likes/comments only for those IDs.
  return sql<FeedRow>`
    with page as (
      select p.id, p.body, p.user_id, p.created_at
      from posts p where p.parent_id is null and p.hidden_at is null
        and (${cursor?.stamp ?? null}::timestamptz is null or (p.created_at, p.id) < (${cursor?.stamp ?? null}::timestamptz, ${cursor?.id ?? null}::text))
        and (${onlyIds == null}::boolean or p.id = any(${onlyIds ?? []}::text[]))
      order by p.created_at desc, p.id desc limit ${limit}
    )
    select p.id, p.body, p.user_id, p.created_at::text as created_at,
      coalesce(u.name, 'Участник') as author, u.image,
      (select count(*) from post_likes l where l.post_id = p.id) as likes,
      exists (select 1 from post_likes l where l.post_id = p.id and l.user_id = ${actorId}) as liked,
      (select count(*) from posts c where c.parent_id = p.id and c.hidden_at is null) as replies
    from page p left join "user" u on u.id = p.user_id
    order by p.created_at desc, p.id desc
  `;
}

async function asItems(sql: Sql, rows: FeedRow[], chars = 20_000) {
  const files = await filesForFeedPosts(rows.map(row => row.id), sql);
  return rows.map(row => ({
    id: row.id,
    author: { id: row.user_id, name: row.author, avatar: avatar(row.image) },
    text: textOnly(row.body, chars),
    media: (files.get(row.id) ?? []).slice(0, 10).map(file => ({
      url: `/api/post-file/${encodeURIComponent(file.id)}`, w: null, h: null,
      type: file.kind, mime: file.mime, name: file.name, size: file.size,
    })),
    likes: Number(row.likes) || 0,
    liked: row.liked === true,
    comments: Number(row.replies) || 0,
    createdAt: stamp(row.created_at),
  }));
}

export async function readMobileFeed(actorId: string, options: { cursor?: string | null; limit?: number } = {}) {
  const limit = options.limit ?? 20;
  if (!Number.isInteger(limit) || limit < 1 || limit > 40) return mobileError(400, "limit должен быть от 1 до 40");
  const cursor = options.cursor ? decodeCursor(options.cursor) : null;
  const sql = await getSql();
  const raw = await pageRows(sql, actorId, limit + 1, cursor);
  const rows = raw.slice(0, limit);
  return { items: await asItems(sql, rows), nextCursor: raw.length > limit ? encodeCursor(rows[rows.length - 1]) : null };
}

export async function readMobileFeedDelta(actorId: string, since: string | null, limit = 20) {
  return withTransaction(async sql => {
    // Writers take the same transaction lock before giving changes their timestamp.
    // Time ranges are half-open [since, until), so no millisecond rounding gap.
    await sql`select pg_advisory_xact_lock(${LOCK})`;
    const [clock] = await sql<{ until: string; first: string }>`
      select date_trunc('milliseconds', clock_timestamp())::text as until,
             coalesce((select active_from::text from mobile_feed_clock where id=1), clock_timestamp()::text) as first
    `;
    const until = stamp(clock.until);
    if (since && Date.parse(since) > Date.parse(until)) return mobileError(400, "since указывает на будущее");
    if (since && Date.parse(since) >= Date.parse(clock.first) && Date.parse(until) - Date.parse(since) <= 7 * 86400_000) {
      const changes = await sql<{ post_id: string; deleted: boolean }>`
        select post_id, deleted from mobile_feed_changes
        where updated_at >= ${since}::timestamptz and updated_at < ${until}::timestamptz
        order by updated_at asc, post_id asc limit ${limit + 1}
      `;
      if (changes.length <= limit) {
        const ids = changes.filter(change => !change.deleted).map(change => change.post_id);
        const rows = ids.length ? await pageRows(sql, actorId, limit, null, ids) : [];
        return { items: await asItems(sql, rows, 1700), deleted: changes.filter(change => change.deleted).map(change => change.post_id),
          nextCursor: null, until, reset: false };
      }
    }
    const raw = await pageRows(sql, actorId, limit + 1, null);
    const rows = raw.slice(0, limit);
    return { items: await asItems(sql, rows, 1700), deleted: [], nextCursor: raw.length > limit ? encodeCursor(rows[rows.length - 1]) : null, until, reset: true };
  });
}

export async function writeMobileLike(actorId: string, id: string, body: Record<string, unknown>) {
  if (!ID.test(id)) return mobileError(404, "Запись не найдена");
  if (body.liked !== undefined && typeof body.liked !== "boolean") return mobileError(400, "liked должен быть true или false");
  return withTransaction(async sql => {
    const [post] = await sql<{ id: string }>`select id from posts where id = ${id} and parent_id is null and hidden_at is null for update`;
    if (!post) return mobileError(404, "Запись не найдена");
    const previous = await sql<{ post_id: string }>`select post_id from post_likes where post_id = ${id} and user_id = ${actorId}`;
    const liked = typeof body.liked === "boolean" ? body.liked : !previous.length;
    if (liked) await sql`insert into post_likes (post_id,user_id) values (${id},${actorId}) on conflict do nothing`;
    else await sql`delete from post_likes where post_id = ${id} and user_id = ${actorId}`;
    const [count] = await sql<{ likes: number }>`select count(*) as likes from post_likes where post_id = ${id}`;
    return { ok: true, likes: Number(count?.likes) || 0, liked };
  });
}

export async function writeMobileComment(actorId: string, id: string, body: Record<string, unknown>) {
  if (!ID.test(id)) return mobileError(404, "Запись не найдена");
  const raw = typeof body.text === "string" ? body.text : typeof body.body === "string" ? body.body : "";
  const prepared = preparePostSource(raw);
  if (!prepared.text || prepared.error) return mobileError(400, prepared.error || "Напишите текст");
  try {
    const result = await createFeedPost(actorId, { parentId: id, body: prepared.text });
    const sql = await getSql();
    const [counts] = await sql<{ likes: number; comments: number }>`
      select (select count(*) from post_likes where post_id = ${id}) as likes,
             (select count(*) from posts where parent_id = ${id} and hidden_at is null) as comments
    `;
    return { ok: true, id: result.id, likes: Number(counts?.likes) || 0, comments: Number(counts?.comments) || 0 };
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === "Запись не найдена") return mobileError(404, error.message);
      if (error.message.startsWith("Слишком много записей")) return mobileError(429, error.message);
      if (/^(?:Аккаунт |Публикации )/.test(error.message)) return mobileError(403, error.message);
    }
    throw error;
  }
}

export async function readMobileBooks(actorId: string) {
  const shelf = await listShelfForActor(actorId, "", false);
  return { shelf: shelf.map(book => ({
    id: book.id, title: book.title, author: book.author, format: book.format,
    cover: book.cover ? `/api/mobile/v1/play/books/${encodeURIComponent(book.id)}/cover` : null,
    progress: { chapter: book.chapter, ratio: book.ratio },
    url: `/api/books/${encodeURIComponent(book.id)}`,
  })) };
}

export async function readMobileBookCover(id: string) {
  if (!ID.test(id)) return mobileError(404, "Книга не найдена");
  const sql = await getSql();
  const [book] = await sql<{ cover: string }>`select cover from shelf_books where id = ${id} and length(cover) <= 700000 limit 1`;
  const match = PORTABLE_COVER.exec(book?.cover || "");
  if (!match) return mobileError(404, "Обложка не найдена");
  const bytes = Buffer.from(match[2], "base64");
  const raster = (match[1] === "image/png" && bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a") ||
    (match[1] === "image/jpeg" && bytes.subarray(0, 3).toString("hex") === "ffd8ff") ||
    (match[1] === "image/gif" && /^GIF8[79]a$/.test(bytes.subarray(0, 6).toString("ascii"))) ||
    (match[1] === "image/webp" && bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP");
  if (!raster) return mobileError(404, "Обложка не найдена");
  return { mime: match[1], bytes: new Uint8Array(bytes) };
}

export async function readMobileWidgets(actorId: string) {
  const { balance, cities } = await readWidgetSnapshot(actorId);
  return { widgets: [
    { id: "balance", kind: "balance", title: "Вубли", subtitle: "", value: balance, updatedAt: null },
    ...cities.filter(row => row.city.trim()).map(({ city, added_at }) => ({
      id: `weather:${city}`, kind: "weather", title: city, subtitle: "Погода", value: { city }, updatedAt: stamp(added_at),
    })),
  ] };
}
