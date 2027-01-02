import { getSql, withTransaction } from "@/lib/db";
import { DISK_ID } from "@/lib/social/disk-path";
import { buildLibrary, dressed, named, pickSongs, type Library, type LibraryPick, type LibraryTrack } from "./library-core";
import { filesOf, knownOf, meetArtists, tagsOf } from "./library.server";
import { SONG_MAX } from "./song-parts";
import { dropSong, songBytes } from "./song-store.server";
import { askEverywhere, gatherArtist } from "./sources";
import { isMusicFile } from "./tags";
import type { ListSong } from "./list-core";
import { chosenPicture, pictureType } from "./photo.server";
import { artistKey } from "./wiki";

/** The music of VVVion: files on the Megadisk of an administrator, open to everyone with an account. */
export type CatalogList = { id: string; name: string; about: string; cover: string; count: number };
export type CatalogTrack = ListSong & { id: string; cover: string; album: string; genre: string; seconds: number };
export type Catalog = Library & { lists: CatalogList[]; fresh: ListSong[] };
export type OwnFile = { id: string; name: string; bytes: number; /** It is in the catalogue already; a playlist may still take it. */ taken: boolean };
const MAX_TRACKS = 20_000, MAX_LISTS = 300, AT_ONCE = 5;

const clip = (value: unknown, size = 180) => (typeof value === "string" ? value.replace(/\0/g, "").replace(/\s+/g, " ").trim().slice(0, size) : "");
export const entryIds = (value: unknown): string[] => {
  const ids = Array.isArray(value) ? [...new Set(value.filter((item): item is string => typeof item === "string" && DISK_ID.test(item)))].slice(0, 200) : [];
  if (!ids.length) throw new Error("Выберите треки");
  return ids;
};
export const srcOf = (id: string) => `/api/music/${id}`;
const listCover = (id: string, rev: number, has: boolean) => (has ? `/api/music/cover?id=${id}&v=${rev}` : "");

export async function catalogRows(): Promise<LibraryTrack[]> {
  const sql = await getSql();
  return sql<LibraryTrack>`select '/api/music/' || c.entry_id as src, c.file, c.title, c.artist, c.album, c.genre, c.seconds
    from music_catalog c left join mega_entries e on e.id = c.entry_id and e.status = 'ok' where c.stored > 0 or e.id is not null order by c.added_at desc, c.entry_id limit ${MAX_TRACKS}`;
}
const trackCover = (id: string, rev: number, has: boolean) => (has ? `/api/music/cover?track=${id}&v=${rev}` : "");
/** Songs with a chosen cover first: an album takes its face from them. And the covers of playlists for songs without one. */
async function wardrobe(tracks: readonly LibraryTrack[]) {
  const sql = await getSql();
  const [own, worn] = await Promise.all([
    sql<{ src: string }>`select '/api/music/' || entry_id as src from music_catalog where cover <> ''`,
    sql<{ src: string; id: string; rev: number }>`select '/api/music/' || i.entry_id as src, l.id::text as id, l.cover_rev as rev from music_catalog_items i join music_catalog_lists l on l.id = i.list_id where l.cover <> '' order by l.updated_at`,
  ]);
  const faces = new Set(own.map((row) => row.src));
  return { ordered: [...tracks.filter((track) => faces.has(track.src)), ...tracks.filter((track) => !faces.has(track.src))], lists: new Map(worn.map((row) => [row.src, listCover(row.id, row.rev, true)])) };
}
const today = () => new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 10);

async function listsOf(): Promise<CatalogList[]> {
  const sql = await getSql();
  const rows = await sql<{ id: string; name: string; about: string; has: boolean; rev: number; count: number }>`
    select l.id::text as id, l.name, l.about, l.cover <> '' as has, l.cover_rev as rev, (count(*) filter (where c.stored > 0 or e.id is not null))::int as count
    from music_catalog_lists l left join music_catalog_items i on i.list_id = l.id left join music_catalog c on c.entry_id = i.entry_id left join mega_entries e on e.id = i.entry_id and e.status = 'ok'
    group by l.id order by l.updated_at desc limit ${MAX_LISTS}`;
  return rows.map(({ has, rev, ...row }) => ({ ...row, cover: listCover(row.id, rev, has) }));
}

let meeting: Promise<unknown> | null = null, metAt = 0;
/** New musicians get their cards behind the scenes; nobody waits for the open catalogues. */
function meetSoon(tracks: readonly LibraryTrack[]) {
  if (meeting || !tracks.length || Date.now() - metAt < 60_000) return;
  metAt = Date.now();
  void sweepTrash().catch(() => undefined);
  meeting = (async () => { for (let step = 0; step < 15; step += 1) if (!await meetArtists(tracks, Date.now() + 9_000)) return; })().catch(() => undefined).finally(() => { meeting = null; });
}

export async function catalogOf(): Promise<Catalog> {
  const tracks = await catalogRows();
  meetSoon(tracks);
  const [known, lists, clothes] = await Promise.all([knownOf(tracks), listsOf(), wardrobe(tracks)]);
  return { ...buildLibrary(clothes.ordered, known), lists, fresh: await counted(dressed(tracks.slice(0, 12), clothes.ordered, { all: true }, clothes.lists)) };
}

export type CatalogPick = LibraryPick | { list: string };
export function catalogPick(input: unknown): CatalogPick {
  const row = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const word = (value: unknown) => (typeof value === "string" && value.length <= 140 ? value : "");
  if (/^[0-9a-f-]{36}$/.test(word(row.list))) return { list: word(row.list) };
  return word(row.artist) ? { artist: word(row.artist) } : word(row.album) ? { album: word(row.album) } : word(row.mix) ? { mix: word(row.mix) } : { all: true };
}
const counted = async (songs: ListSong[]): Promise<ListSong[]> => { const counts = await (await import("./charts.server")).playCounts(); return songs.map((song) => ({ ...song, plays: counts.get(song.src) ?? 0 })); };
export async function catalogSongs(pick: CatalogPick): Promise<ListSong[]> { return counted(await songsFor(pick)); }
async function songsFor(pick: CatalogPick): Promise<ListSong[]> {
  if ("list" in pick) {
    const sql = await getSql();
    const [songs, [list]] = await Promise.all([sql<ListSong>`select '/api/music/' || c.entry_id as src, c.file, c.title, c.artist from music_catalog_items i
      join music_catalog c on c.entry_id = i.entry_id left join mega_entries e on e.id = c.entry_id and e.status = 'ok' where i.list_id = ${pick.list}::uuid and (c.stored > 0 or e.id is not null) order by i.id`,
    sql<{ rev: number }>`select cover_rev as rev from music_catalog_lists where id = ${pick.list}::uuid and cover <> ''`]);
    return list ? songs.map((song) => ({ ...song, art: listCover(pick.list, list.rev, true) })) : songs;
  }
  const tracks = await catalogRows();
  if (!tracks.length) return [];
  const [known, clothes] = await Promise.all([knownOf(tracks), wardrobe(tracks)]);
  return dressed(pickSongs(tracks, known, pick, new Set(), today()).slice(0, 1_000), clothes.ordered, pick, clothes.lists);
}

/** Where the file lies: in the storage of the site ("stored" is its size) or on somebody's Megadisk. Null: it is not in the catalogue. */
export async function catalogSource(id: string): Promise<{ stored: number; file: string; mime: string; owner: string | null } | null> {
  const sql = await getSql();
  const [row] = await sql<{ stored: string; file: string; mime: string; owner: string | null }>`select c.stored::text as stored, c.file, c.mime, e.user_id as owner
    from music_catalog c left join mega_entries e on e.id = c.entry_id and e.status = 'ok' where c.entry_id = ${id} and (c.stored > 0 or e.id is not null)`;
  return row ? { ...row, stored: Number(row.stored) } : null;
}
export async function catalogHas(id: string): Promise<boolean> { const sql = await getSql(); return (await sql`select 1 as one from music_catalog where entry_id = ${id}`).length > 0; }

export async function coverOf(id: string): Promise<{ bytes: Uint8Array; type: string } | null> {
  const sql = await getSql();
  const [row] = await sql<{ cover: string }>`select cover from music_catalog_lists where id = ${id}::uuid and cover <> ''`;
  if (!row) return null;
  const bytes = Buffer.from(row.cover, "base64");
  return { bytes, type: pictureType(bytes) || "image/jpeg" };
}

// ---------- what only an administrator does; the callers check it ----------

/** Music on the Megadisk of this administrator, and what of it the catalogue has already. */
export async function ownMusic(userId: string): Promise<OwnFile[]> {
  const sql = await getSql();
  const [files, taken] = await Promise.all([filesOf(userId), sql<{ entry_id: string }>`select entry_id from music_catalog`]);
  const have = new Set(taken.map((row) => row.entry_id));
  return files.filter((file) => file.src.startsWith("/api/mega/") ).slice(0, 2_000).map(({ id, name, bytes }) => ({ id, name, bytes, taken: have.has(id) }));
}

/** Reads the tags of the files and puts them into the catalogue, and into a playlist when one is named. */
export async function addTracks(userId: string, ids: string[], list = ""): Promise<number> {
  const sql = await getSql();
  const files = (await filesOf(userId)).filter((file) => file.src.startsWith("/api/mega/") && ids.includes(file.id));
  let added = 0;
  for (let from = 0; from < files.length; from += AT_ONCE) {
    await Promise.all(files.slice(from, from + AT_ONCE).map(async (file) => {
      const tags = await tagsOf(userId, file).catch(() => null);
      const { title, artist } = named({ title: tags?.title ?? "", artist: tags?.artist ?? "", file: file.name });
      await sql`insert into music_catalog (entry_id, file, title, artist, album, genre, seconds)
        values (${file.id}, ${clip(file.name)}, ${clip(title)}, ${clip(artist)}, ${clip(tags?.album)}, ${clip(tags?.genre, 80)}, ${Math.min(86_400, Math.round(tags?.duration ?? 0))}) on conflict (entry_id) do nothing`;
      added += 1;
    }));
  }
  if (list) await putInList(list, ids);
  await meetArtists(await catalogRows(), Date.now() + 8_000).catch(() => 0);
  return added;
}
/** A song the browser has just sent to the storage of the site. */
export async function addUploaded(input: Record<string, unknown>): Promise<number> {
  const id = entryIds([input.id])[0]!, size = Number(input.size), name = clip(input.name), mime = clip(input.mime, 100);
  if (!Number.isSafeInteger(size) || size < 1 || size > SONG_MAX || !isMusicFile(name, mime)) throw new Error("Такой файл не подходит");
  // The last part shows that the song came whole.
  await songBytes(id, size, size - 1, size).catch(() => { throw new Error("Песня загрузилась не целиком. Попробуйте ещё раз"); });
  const tags = await tagsOf("", { id, src: srcOf(id), name, mime, bytes: size }).catch(() => null);
  const { title, artist } = named({ title: tags?.title ?? "", artist: tags?.artist ?? "", file: name });
  const sql = await getSql();
  await sql`insert into music_catalog (entry_id, file, title, artist, album, genre, seconds, stored, mime)
    values (${id}, ${name}, ${clip(title)}, ${clip(artist)}, ${clip(tags?.album)}, ${clip(tags?.genre, 80)}, ${Math.min(86_400, Math.round(tags?.duration ?? 0))}, ${size}, ${mime}) on conflict (entry_id) do nothing`;
  if (typeof input.list === "string" && input.list) await putInList(input.list, [id]);
  metAt = 0;
  meetSoon(await catalogRows());
  return 1;
}
export async function catalogTracks(): Promise<CatalogTrack[]> {
  const sql = await getSql();
  const [rows, covers] = await Promise.all([catalogRows(), sql<{ id: string; rev: number }>`select entry_id as id, cover_rev as rev from music_catalog where cover <> ''`]);
  const revs = new Map(covers.map((row) => [row.id, row.rev]));
  return rows.slice(0, 2_000).map((row) => { const id = row.src.slice("/api/music/".length); return { ...row, id, cover: trackCover(id, revs.get(id) ?? 0, revs.has(id)) }; });
}
/** The words and the chosen cover of a song, for the player and the editor. */
export async function trackCard(id: string): Promise<{ title: string; artist: string; album: string; genre: string; cover: string } | null> {
  const sql = await getSql();
  const [row] = await sql<{ title: string; artist: string; album: string; genre: string; has: boolean; rev: number }>`select title, artist, album, genre, cover <> '' as has, cover_rev as rev from music_catalog where entry_id = ${id}`;
  if (!row) return null;
  const { has, rev, ...words } = row;
  return { ...words, cover: trackCover(id, rev, has) };
}
export async function trackPicture(id: string): Promise<{ bytes: Uint8Array; type: string } | null> {
  const sql = await getSql();
  const [row] = await sql<{ cover: string }>`select cover from music_catalog where entry_id = ${id} and cover <> ''`;
  if (!row) return null;
  const bytes = Buffer.from(row.cover, "base64");
  return { bytes, type: pictureType(bytes) || "image/jpeg" };
}
export async function editTrack(id: string, input: Record<string, unknown>) {
  const title = clip(input.title);
  if (!title) throw new Error("Назовите трек");
  // Undefined: the cover stays; an empty text gives back the one inside the file.
  const cover = input.cover === undefined ? null : chosenPicture(input.cover);
  const sql = await getSql();
  await sql`update music_catalog set title = ${title}, artist = ${clip(input.artist)}, album = ${clip(input.album)}, genre = ${clip(input.genre, 80)},
    cover = coalesce(${cover}::text, cover), cover_rev = cover_rev + ${cover === null ? 0 : 1}::int where entry_id = ${id}`;
  await meetArtists(await catalogRows(), Date.now() + 5_000).catch(() => 0);
}
/** A file of a Megadisk stays there; an uploaded song leaves the storage of the site. */
export async function dropTracks(ids: string[]) {
  const sql = await getSql();
  await sql`with gone as (delete from music_catalog where entry_id = any(${ids}::text[]) returning entry_id, stored)
    insert into music_trash (entry_id, stored) select entry_id, stored from gone where stored > 0 on conflict (entry_id) do nothing`;
  void sweepTrash().catch(() => undefined);
}
let sweeping: Promise<void> | null = null;
/** Takes removed songs out of the storage. What did not go stays in the table for the next time. */
export function sweepTrash(): Promise<void> {
  return sweeping ??= (async () => {
    const sql = await getSql();
    for (const row of await sql<{ id: string; stored: string }>`select entry_id as id, stored::text as stored from music_trash order by at limit 200`) {
      await dropSong(row.id, Number(row.stored));
      await sql`delete from music_trash where entry_id = ${row.id}`;
    }
  })().finally(() => { sweeping = null; });
}

const listIdOf = (value: unknown) => { if (typeof value !== "string" || !/^[0-9a-f-]{36}$/.test(value)) throw new Error("Плейлист не найден"); return value; };
export async function saveList(input: Record<string, unknown>): Promise<string> {
  const name = clip(input.name, 80), about = clip(input.about, 200);
  if (!name) throw new Error("Назовите плейлист");
  // Undefined: the cover stays as it is; an empty text removes it.
  const cover = input.cover === undefined ? null : chosenPicture(input.cover);
  return withTransaction(async (sql) => {
    if (input.id) {
      const [row] = await sql<{ id: string }>`update music_catalog_lists set name = ${name}, about = ${about}, updated_at = now(),
        cover = coalesce(${cover}::text, cover), cover_rev = cover_rev + ${cover === null ? 0 : 1} where id = ${listIdOf(input.id)}::uuid returning id::text as id`;
      if (!row) throw new Error("Плейлист не найден");
      return row.id;
    }
    const [count] = await sql<{ n: number }>`select count(*)::int as n from music_catalog_lists`;
    if ((count?.n ?? 0) >= MAX_LISTS) throw new Error(`Можно создать до ${MAX_LISTS} плейлистов`);
    const [row] = await sql<{ id: string }>`insert into music_catalog_lists (name, about, cover) values (${name}, ${about}, ${cover ?? ""}) returning id::text as id`;
    return row!.id;
  });
}
export async function dropList(id: unknown) { const sql = await getSql(); await sql`delete from music_catalog_lists where id = ${listIdOf(id)}::uuid`; }
export async function putInList(list: unknown, ids: string[]) {
  const id = listIdOf(list);
  await withTransaction(async (sql) => {
    const [row] = await sql<{ id: string }>`update music_catalog_lists set updated_at = now() where id = ${id}::uuid returning id::text as id`;
    if (!row) throw new Error("Плейлист не найден");
    for (const entry of ids) await sql`insert into music_catalog_items (list_id, entry_id) select ${id}::uuid, entry_id from music_catalog where entry_id = ${entry} on conflict do nothing`;
  });
}
export async function takeFromList(list: unknown, ids: string[]) { const sql = await getSql(); await sql`delete from music_catalog_items where list_id = ${listIdOf(list)}::uuid and entry_id = any(${ids}::text[])`; }

/** A card of a musician written by hand. It wins over the open catalogues and serves everyone. */
export async function saveArtist(input: Record<string, unknown>): Promise<string> {
  const title = clip(input.title, 120);
  const key = artistKey(clip(input.key, 120) || title);
  if (title.length < 2 || !key) throw new Error("Назовите исполнителя");
  const written = typeof input.about === "string" ? input.about.replace(/\0/g, "").trim().slice(0, 1_200) : "";
  // Nothing written: the story comes from the open catalogues, as for every other musician.
  const facts = written ? null : await Promise.race([gatherArtist(title, askEverywhere).catch(() => null), new Promise<null>((done) => setTimeout(() => done(null), 12_000))]);
  const about = written || facts?.about || "", url = facts?.url ?? "";
  const chosen = clip(input.genres, 200).split(",").map((item) => item.trim().slice(0, 40)).filter(Boolean).slice(0, 5);
  const genres = chosen.length ? chosen : facts?.genres ?? [];
  const photo = input.photo === undefined ? null : chosenPicture(input.photo);
  const mark = input.agent === "yes" ? true : input.agent === "no" ? false : null;
  const type = photo ? pictureType(Buffer.from(photo.slice(0, 64), "base64")) : "";
  const sql = await getSql();
  // "own" in place of an address says that the photo is ours.
  await sql`insert into music_artists (key, name, title, about, url, image, spare, genres, found, own, photo, photo_type, photo_at, agent_own, checked_at)
    values (${key}, ${title}, ${title}, ${about}, ${url}, ${photo ? "own" : facts?.image ?? ""}, ${JSON.stringify(facts?.spare ?? [])}::jsonb, ${JSON.stringify(genres)}::jsonb, true, true, ${photo ?? ""}, ${type}, ${photo ? new Date().toISOString() : null}::timestamptz, ${mark}::boolean, now() - ${about ? 0 : 156}::int * interval '1 hour')
    on conflict (key) do update set title = excluded.title, about = excluded.about, url = case when excluded.url = '' then music_artists.url else excluded.url end, genres = excluded.genres, found = true, own = true, agent_own = excluded.agent_own, checked_at = excluded.checked_at,
      image = case when ${photo === null} and music_artists.image <> '' then music_artists.image else excluded.image end,
      photo = case when ${photo === null} then music_artists.photo else excluded.photo end,
      photo_type = case when ${photo === null} then music_artists.photo_type else excluded.photo_type end,
      photo_at = case when ${photo === null} then music_artists.photo_at else now() end`;
  return key;
}
/** Back to what the open catalogues say. */
export async function resetArtist(value: unknown) {
  const key = artistKey(clip(value, 120));
  const sql = await getSql();
  const [row] = await sql<{ name: string }>`delete from music_artists where key = ${key} returning name`;
  if (row) await meetArtists([{ src: "", file: "", title: "", artist: row.name, album: "", genre: "", seconds: 0 }], Date.now() + 8_000).catch(() => 0);
}
