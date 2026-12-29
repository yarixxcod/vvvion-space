import { openChats } from "@/lib/ai/chat-seal.server";
import { showChatTitle } from "@/lib/ai/defaults";
import { getSql } from "@/lib/db";
import { artistKey } from "@/lib/music/wiki";
import { splitArtists } from "@/lib/music/artists";
import { around, otherKeys, plain, rank, SEARCH_FEW, SEARCH_KINDS, SEARCH_MANY, wordsOf, type SearchAnswer, type SearchItem, type SearchKind } from "@/lib/search-core";
import { feedSelect, EMPTY_FEED_QUERY } from "./feed-query";
import { searchCircle, validGlobalQuery } from "./global-search.server";

type Ask = { userId: string; query: string; words: string[]; /** "%word%" for each word, letters already plain. */ like: string[]; size: number };
const bare = (html: string) => html.replace(/<[^>]*(?:>|$)/g, " ").replace(/\s+/g, " ").trim();
const best = <T>(rows: readonly T[], words: string[], name: (row: T) => string, more: (row: T) => string = () => "") =>
  rows.map((row, at) => ({ row, at, score: rank(words, name(row), more(row)) })).filter((item) => item.score > 0).sort((a, b) => b.score - a.score || a.at - b.at).map(({ row }) => row);

/** Name and handle only: an address of somebody's mail is not something others look people up by here. */
async function people({ userId, words, like, size }: Ask): Promise<SearchItem[]> {
  const sql = await getSql();
  const rows = await sql<{ id: string; name: string; image: string | null; handle: string | null; friend: boolean }>`
    select u.id, coalesce(u.name, 'Участник') as name, u.image, h.handle,
      exists (select 1 from friend_links f where f.status = 'accepted' and ((f.from_id = ${userId} and f.to_id = u.id) or (f.to_id = ${userId} and f.from_id = u.id))) as friend
    from "user" u left join user_handles h on h.user_id = u.id
    where u.id <> ${userId} and not circle_has_block(${userId}, u.id)
      and replace(lower(coalesce(u.name, '') || ' ' || coalesce(h.handle, '')), 'ё', 'е') like all(${like}::text[])
      and not exists (select 1 from members m where m.user_id = u.id and m.banned_at is not null)
      and not exists (select 1 from circle_agent a where a.user_id = u.id)
    order by friend desc, u.name, u.id limit 60`;
  return best(rows, words, (row) => row.name, (row) => row.handle ?? "").sort((a, b) => Number(b.friend) - Number(a.friend)).slice(0, size)
    .map((row) => ({ id: row.id, title: row.name, note: row.handle ? `@${row.handle}` : "", path: "", person: { id: row.id, name: row.name, image: row.image, handle: row.handle } }));
}

async function chats({ userId, query, size }: Ask): Promise<SearchItem[]> {
  const rows = await searchCircle(await getSql(), userId, query);
  return rows.slice(0, size).map((row) => ({ id: row.roomId, title: row.title ?? "", note: row.snippet ?? "", path: `/?place=chat&room=${encodeURIComponent(row.roomId)}` }));
}

/** By the title, and by the words of any message; the line under the title shows the place. */
async function ai({ userId, words, size }: Ask): Promise<SearchItem[]> {
  const sql = await getSql();
  const all = await sql<{ id: string; title: string; messages: unknown }>`select id, title, messages from saved_chats where user_id = ${userId} order by updated_at desc limit 200`;
  await openChats(all);
  // The words lie sealed, so the search goes through them here and not in the database.
  const has = (text: string) => { const low = text.toLowerCase().replaceAll("ё", "е"); return words.every((word) => low.includes(word)); };
  const rows = all.flatMap((row) => {
    let hit: string | null = null;
    for (const item of (row.messages as { content?: unknown }[]).slice().reverse()) if (typeof item?.content === "string" && has(item.content.slice(0, 60_000))) { hit = item.content.slice(0, 60_000); break; }
    return hit !== null || has(row.title) ? [{ id: row.id, title: row.title, hit }] : [];
  }).slice(0, 60);
  return rows.map((row) => ({ row, title: showChatTitle(row.title) })).sort((a, b) => Number(rank(words, b.title) > 0) - Number(rank(words, a.title) > 0)).slice(0, size)
    .map(({ row, title }) => ({ id: row.id, title, note: row.hit ? around(bare(row.hit), words) : "", path: `/?chat=${encodeURIComponent(row.id)}` }));
}

async function projects({ userId, words, size }: Ask): Promise<SearchItem[]> {
  const [{ projectTitles }, { listForge }] = await Promise.all([import("@/lib/mobile/projects.server"), import("./forge-store.server")]);
  const [made, forge] = await Promise.all([projectTitles(userId), listForge(userId, 0)]);
  const rows = [
    ...forge.rows.map((row) => ({ id: row.id, title: row.name.replace(/\.forge\.json$/, ""), note: "Forge", path: `/forge?project=${encodeURIComponent(row.id)}` })),
    ...made.map((row) => ({ id: row.key, title: row.title, note: row.chat, path: `/projects?item=${encodeURIComponent(row.key)}` })),
  ];
  return best(rows, words, (row) => row.title, (row) => row.note).slice(0, size);
}

async function files({ userId, query, words, size }: Ask): Promise<SearchItem[]> {
  const { findFiles } = await import("@/lib/mobile/storage.server");
  const { items } = await findFiles(userId, query.slice(0, 80));
  return best(items, words, (row) => row.name).slice(0, size).map((row) => {
    const place = row.place === "mega" ? "mega" as const : "disk" as const;
    const url = place === "mega" ? `/api/mega/${row.id}?view=1` : `/api/disk/${row.id}`;
    return { id: row.id, title: row.name, note: row.parentName ?? "", path: row.folder ? "/disk" : url, ...(/^image\/(?:png|jpe?g|webp|gif)$/.test(row.mime) && row.size < 4_000_000 ? { image: url } : {}), file: { place, id: row.id, mime: row.mime, size: row.size, folder: row.folder } };
  });
}

/** Musicians first, then songs: of VVVion and the person's own. */
async function music({ userId, words, size }: Ask): Promise<SearchItem[]> {
  const [{ catalogRows }, library] = await Promise.all([import("@/lib/music/catalog.server"), import("@/lib/music/library.server")]);
  const [ours, mine] = await Promise.all([catalogRows(), library.tracksOf(userId)]);
  const tracks = [...ours, ...mine], names = new Map<string, string>();
  for (const track of tracks) for (const name of splitArtists(track.artist)) if (!names.has(artistKey(name)) && rank(words, name)) names.set(artistKey(name), name);
  const singers = best([...names.values()], words, (name) => name).slice(0, Math.ceil(size / 2));
  const known = new Map((await library.knownOf(tracks.filter((track) => splitArtists(track.artist).some((name) => singers.includes(name)))).catch(() => [])).map((row) => [row.key, row]));
  const songs = best(tracks, words, (row) => row.title || row.file, (row) => `${row.artist} ${row.album} ${row.file}`).slice(0, size);
  return [
    ...singers.map((name) => { const fact = known.get(artistKey(name)); return { id: `artist:${artistKey(name)}`, title: fact?.found && fact.title ? fact.title : name, note: (fact?.genres ?? []).slice(0, 2).join(", "), path: "", image: fact?.image || undefined, artist: name }; }),
    ...songs.map((row) => ({ id: row.src, title: row.title || row.file, note: row.artist, path: "", song: { src: row.src, file: row.file, title: row.title, artist: row.artist } })),
  ];
}

async function posts({ userId, query, words, size }: Ask): Promise<SearchItem[]> {
  const sql = await getSql();
  const ask = feedSelect(userId, { ...EMPTY_FEED_QUERY, query }, 40);
  const rows = await sql.query<{ id: string; body: string; user_id: string; author: string; image: string | null }>(ask.sql, ask.values);
  if (!rows.length) return [];
  const away = new Set((await sql<{ id: string }>`select id from unnest(${[...new Set(rows.map((row) => row.user_id))]}::text[]) as id where circle_has_block(${userId}, id)`).map((row) => row.id));
  return rows.filter((row) => !away.has(row.user_id)).slice(0, size).map((row) => ({ id: row.id, title: around(bare(row.body), words, 140) || "…", note: row.author, path: `/c/feed?post=${row.id}`, image: row.image ?? undefined }));
}

async function books({ words, like, size }: Ask): Promise<SearchItem[]> {
  const sql = await getSql();
  const [shelf, screen] = await Promise.all([
    sql<{ id: string; title: string; author: string }>`select id::text as id, title, coalesce(author, '') as author from shelf_books where replace(lower(title || ' ' || coalesce(author, '')), 'ё', 'е') like all(${like}::text[]) order by added_at desc limit 60`,
    sql<{ id: string; title: string; thumb: string }>`select id::text as id, title, thumb from screen_videos where replace(lower(title), 'ё', 'е') like all(${like}::text[]) order by created_at desc limit 60`,
  ]);
  return best([
    ...shelf.map((row) => ({ id: row.id, title: row.title, note: row.author, path: `/c/play?book=${row.id}`, icon: "book" })),
    ...screen.map((row) => ({ id: row.id, title: row.title, note: "", path: `/c/play?video=${row.id}`, icon: "film" })),
  ], words, (row) => row.title, (row) => row.note).slice(0, size);
}

const SOURCES: Record<SearchKind, (ask: Ask) => Promise<SearchItem[]>> = { people, chats, ai, projects, files, music, posts, books };

/** One broken or slow source leaves its group out; the rest is shown. */
async function look(userId: string, query: string, kinds: readonly SearchKind[], size: number): Promise<SearchAnswer["groups"]> {
  const words = wordsOf(query);
  const ask: Ask = { userId, query, words, like: words.map((word) => `%${word.replace(/[\\%_]/g, "\\$&")}%`), size };
  const found = await Promise.all(kinds.map(async (kind) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<SearchItem[]>((done) => { timer = setTimeout(done, 6_000, []); });
    const items = await Promise.race([SOURCES[kind](ask), late]).catch((error: unknown) => { console.warn("[search]", kind, error instanceof Error ? error.message.slice(0, 160) : "failed"); return []; }).finally(() => clearTimeout(timer));
    return { kind, items };
  }));
  return found.filter((group) => group.items.length);
}

/** Everything this person may see. [kind] narrows it and shows more of it. The caller has checked that the account is active. */
export async function searchAll(userId: string, raw: string, kind: string = ""): Promise<SearchAnswer> {
  const query = validGlobalQuery(raw);
  if (plain(query).length < 2) return { query, turned: "", groups: [] };
  const one = SEARCH_KINDS.find((item) => item === kind);
  const kinds = one ? [one] : SEARCH_KINDS, size = one ? SEARCH_MANY : SEARCH_FEW;
  const groups = await look(userId, query, kinds, size);
  const other = groups.length ? "" : otherKeys(query);
  if (!other) return { query, turned: "", groups };
  const turned = await look(userId, other, kinds, size);
  return { query, turned: turned.length ? other : "", groups: turned };
}
