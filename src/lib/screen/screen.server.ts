import { getSql } from "@/lib/db";
import { assertAdmin } from "@/lib/social/access";
import type { ParsedVideo, ScreenProvider } from "@/lib/screen/parse";
import type { ScreenCursor, ScreenVideo } from "@/lib/screen/service";

/** The shelf of videos for the site and for the app. */
function clip(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  // eslint-disable-next-line no-control-regex -- Strip forbidden control bytes from untrusted input.
  return value.replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

function thumbOk(value: string): string {
  if (!value.startsWith("https://") || value.length > 500) return "";
  try {
    const host = new URL(value).hostname.toLowerCase();
    const fine =
      host === "i.ytimg.com" ||
      host.endsWith(".ytimg.com") ||
      host === "rutube.ru" ||
      host.endsWith(".rutube.ru") ||
      host.endsWith(".vk.com") ||
      host.endsWith(".userapi.com") ||
      host.endsWith(".vkuser.net") ||
      host.endsWith(".mycdn.me");
    return fine ? value : "";
  } catch {
    return "";
  }
}

async function pullJson(url: string): Promise<Record<string, unknown> | null> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  if (parsed.protocol !== "https:" || (host !== "www.youtube.com" && host !== "rutube.ru")) return null;
  try {
    const response = await fetch(parsed, {
      redirect: "manual",
      signal: AbortSignal.timeout(8_000),
      headers: { accept: "application/json", "user-agent": "vvvion.space" },
    });
    if (!response.ok || response.status >= 300) return null;
    const text = await response.text();
    if (text.length > 200_000 || text.trim().startsWith("<")) return null;
    const json = JSON.parse(text) as unknown;
    return json && typeof json === "object" ? (json as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

async function describe(link: ParsedVideo | null): Promise<{ title: string; thumb: string }> {
  if (!link) return { title: "Ролик", thumb: "" };
  if (link.provider === "youtube") {
    const json = await pullJson(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${link.externalId}`)}&format=json`,
    );
    return {
      title: clip(json?.title, 180) || "Ролик YouTube",
      thumb: `https://i.ytimg.com/vi/${link.externalId}/hqdefault.jpg`,
    };
  }
  if (link.provider === "rutube") {
    const json = await pullJson(`https://rutube.ru/api/video/${link.externalId}/`);
    return {
      title: clip(json?.title, 180) || "Ролик Rutube",
      thumb: thumbOk(clip(json?.thumbnail_url, 500)),
    };
  }
  return { title: "Видео ВКонтакте", thumb: "" };
}

export const SCREEN_PAGE_SIZE = 80;
export const VIDEO_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function readScreenPage(before: ScreenCursor | null, limit: number): Promise<ScreenVideo[]> {
  const sql = await getSql();
  const rows = await sql<{
    id: string;
    provider: ScreenProvider;
    title: string;
    thumb: string;
    embed_url: string;
    created_at: string;
  }>`
    select id, provider, title, thumb, embed_url, created_at::text as created_at
    from screen_videos
    where (${before?.createdAt ?? null}::timestamptz is null
      or (created_at, id) < (${before?.createdAt ?? null}::timestamptz, ${before?.id ?? null}::text))
    order by created_at desc, id desc
    limit ${limit}
  `;
  return rows.map((row) => ({
    id: row.id,
    provider: row.provider,
    title: row.title,
    thumb: thumbOk(row.thumb),
    embedUrl: row.embed_url,
    createdAt: row.created_at,
  }));
}

export async function screenVideo(id: string): Promise<ScreenVideo | null> {
  if (!VIDEO_ID.test(id)) return null;
  const sql = await getSql();
  const [row] = await sql<{ id: string; provider: ScreenProvider; title: string; thumb: string; embed_url: string; created_at: string }>`
    select id, provider, title, thumb, embed_url, created_at::text as created_at from screen_videos where id = ${id} limit 1
  `;
  if (!row || !["youtube", "rutube", "vk"].includes(row.provider)) return null;
  return { id: row.id, provider: row.provider, title: row.title, thumb: thumbOk(row.thumb), embedUrl: row.embed_url, createdAt: row.created_at };
}

export async function addVideo(userId: string, data: ParsedVideo): Promise<ScreenVideo> {
  await assertAdmin(userId);
  const meta = await describe(data);
  const sql = await getSql();
  const id = crypto.randomUUID();
  const rows = await sql<{ id: string }>`
    insert into screen_videos (id, added_by, provider, external_id, embed_url, title, thumb)
    values (${id}, ${userId}, ${data.provider}, ${data.externalId}, ${data.embedUrl}, ${meta.title}, ${meta.thumb})
    on conflict (provider, external_id) do update
      set title = excluded.title,
          thumb = excluded.thumb,
          embed_url = excluded.embed_url
    returning id
  `;
  return {
    id: rows[0]?.id || id,
    provider: data.provider,
    title: meta.title,
    thumb: meta.thumb,
    embedUrl: data.embedUrl,
    createdAt: new Date().toISOString(),
  };
}

export async function dropVideo(userId: string, id: string): Promise<{ ok: true }> {
  await assertAdmin(userId);
  const sql = await getSql();
  await sql`delete from screen_videos where id = ${id}`;
  return { ok: true };
}
