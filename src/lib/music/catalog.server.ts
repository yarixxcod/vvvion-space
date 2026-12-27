import { getSql, withTransaction } from "@/lib/db";
import { DISK_ID } from "@/lib/social/disk-path";
import { buildLibrary, named, pickSongs, type Library, type LibraryPick, type LibraryTrack } from "./library-core";
import { filesOf, knownOf, meetArtists, tagsOf } from "./library.server";
import type { ListSong } from "./list-core";
import { chosenPicture, pictureType } from "./photo.server";
import { artistKey } from "./wiki";

/** The music of VVVion: files on the Megadisk of an administrator, open to everyone with an account. */
export type CatalogList = { id: string; name: string; about: string; cover: string; count: number };
export type CatalogTrack = ListSong & { id: string; album: string; genre: string; seconds: number };
export type Catalog = Library & { lists: CatalogList[]; fresh: ListSong[] };
export type OwnFile = { id: string; name: string; bytes: number };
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
    from music_catalog c join mega_entries e on e.id = c.entry_id and e.status = 'ok' order by c.added_at desc, c.entry_id limit ${MAX_TRACKS}`;
}
const songOf = ({ src, file, title, artist }: LibraryTrack): ListSong => ({ src, file, title, artist });
const today = () => new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 10);

async function listsOf(): Promise<CatalogList[]> {
  const sql = await getSql();
  const rows = await sql<{ id: string; name: string; about: string; has: boolean; rev: number; count: number }>`
    select l.id::text as id, l.name, l.about, l.cover <> '' as has, l.cover_rev as rev, count(e.id)::int as count
    from music_catalog_lists l left join music_catalog_items i on i.list_id = l.id left join mega_entries e on e.id = i.entry_id and e.status = 'ok'
    group by l.id order by l.updated_at desc limit ${MAX_LISTS}`;
  return rows.map(({ has, rev, ...row }) => ({ ...row, cover: listCover(row.id, rev, has) }));
}

let meeting: Promise<unknown> | null = null, metAt = 0;
/** New musicians get their cards behind the scenes; nobody waits for the open catalogues. */
function meetSoon(tracks: readonly LibraryTrack[]) {
  if (meeting || !tracks.length || Date.now() - metAt < 60_000) return;
  metAt = Date.now();
  meeting = (async () => { for (let step = 0; step < 15; step += 1) if (!await meetArtists(tracks, Date.now() + 9_000)) return; })().catch(() => undefined).finally(() => { meeting = null; });
}

export async function catalogOf(): Promise<Catalog> {
  const tracks = await catalogRows();
  meetSoon(tracks);
  const [known, lists] = await Promise.all([knownOf(tracks), listsOf()]);
  return { ...buildLibrary(tracks, known), lists, fresh: tracks.slice(0, 12).map(songOf) };
}

export type CatalogPick = LibraryPick | { list: string };
export function catalogPick(input: unknown): CatalogPick {
  const row = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const word = (value: unknown) => (typeof value === "string" && value.length <= 140 ? value : "");
  if (/^[0-9a-f-]{36}$/.test(word(row.list))) return { list: word(row.list) };
  return word(row.artist) ? { artist: word(row.artist) } : word(row.album) ? { album: word(row.album) } : word(row.mix) ? { mix: word(row.mix) } : { all: true };
}
export async function catalogSongs(pick: CatalogPick): Promise<ListSong[]> {
  if ("list" in pick) {
    const sql = await getSql();
    return sql<ListSong>`select '/api/music/' || c.entry_id as src, c.file, c.title, c.artist from music_catalog_items i
      join music_catalog c on c.entry_id = i.entry_id join mega_entries e on e.id = c.entry_id and e.status = 'ok' where i.list_id = ${pick.list}::uuid order by i.id`;
  }
  const tracks = await catalogRows();
  if (!tracks.length) return [];
  return pickSongs(tracks, await knownOf(tracks), pick, new Set(), today()).slice(0, 1_000).map(songOf);
}

/** Whose Megadisk holds the file. Null: it is not in the catalogue. */
export async function catalogOwner(id: string): Promise<string | null> {
  const sql = await getSql();
  const [row] = await sql<{ user_id: string }>`select e.user_id from music_catalog c join mega_entries e on e.id = c.entry_id and e.status = 'ok' where c.entry_id = ${id}`;
  return row?.user_id ?? null;
}

export async function coverOf(id: string): Promise<{ bytes: Uint8Array; type: string } | null> {
  const sql = await getSql();
  const [row] = await sql<{ cover: string }>`select cover from music_catalog_lists where id = ${id}::uuid and cover <> ''`;
  if (!row) return null;
  const bytes = Buffer.from(row.cover, "base64");
  return { bytes, type: pictureType(bytes) || "image/jpeg" };
}

// ---------- what only an administrator does; the callers check it ----------

/** Music on the Megadisk of this administrator that is not in the catalogue yet. */
export async function ownMusic(userId: string): Promise<OwnFile[]> {
  const sql = await getSql();
  const [files, taken] = await Promise.all([filesOf(userId), sql<{ entry_id: string }>`select entry_id from music_catalog`]);
  const have = new Set(taken.map((row) => row.entry_id));
  return files.filter((file) => file.src.startsWith("/api/mega/") && !have.has(file.id)).slice(0, 2_000).map(({ id, name, bytes }) => ({ id, name, bytes }));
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
export async function catalogTracks(): Promise<CatalogTrack[]> {
  return (await catalogRows()).slice(0, 2_000).map((row) => ({ ...row, id: row.src.slice("/api/music/".length) }));
}
export async function editTrack(id: string, input: Record<string, unknown>) {
  const title = clip(input.title);
  if (!title) throw new Error("Назовите трек");
  const sql = await getSql();
  await sql`update music_catalog set title = ${title}, artist = ${clip(input.artist)}, album = ${clip(input.album)}, genre = ${clip(input.genre, 80)} where entry_id = ${id}`;
  await meetArtists(await catalogRows(), Date.now() + 5_000).catch(() => 0);
}
/** The file itself stays on the Megadisk. */
export async function dropTracks(ids: string[]) { const sql = await getSql(); await sql`delete from music_catalog where entry_id = any(${ids}::text[])`; }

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
  const about = typeof input.about === "string" ? input.about.replace(/\0/g, "").trim().slice(0, 1_200) : "";
  const genres = clip(input.genres, 200).split(",").map((item) => item.trim().slice(0, 40)).filter(Boolean).slice(0, 5);
  const photo = input.photo === undefined ? null : chosenPicture(input.photo);
  const type = photo ? pictureType(Buffer.from(photo.slice(0, 64), "base64")) : "";
  const sql = await getSql();
  // "own" in place of an address says that the photo is ours.
  await sql`insert into music_artists (key, name, title, about, image, genres, found, own, photo, photo_type, photo_at)
    values (${key}, ${title}, ${title}, ${about}, ${photo ? "own" : ""}, ${JSON.stringify(genres)}::jsonb, true, true, ${photo ?? ""}, ${type}, now())
    on conflict (key) do update set title = excluded.title, about = excluded.about, genres = excluded.genres, found = true, own = true, checked_at = now(),
      image = case when ${photo === null} then music_artists.image else excluded.image end,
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
