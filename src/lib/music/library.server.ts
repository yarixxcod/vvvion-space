import { withoutDoubles, type YandexSong } from "./yandex-core";
import { getSql } from "@/lib/db";
import { DISK_ID } from "@/lib/social/disk-path";
import { splitArtists } from "./artists";
import { buildLibrary, dressed, likedFirst, named, pickSongs, type KnownArtist, type Library, type LibraryPick, type LibraryTrack } from "./library-core";
import type { ListSong } from "./list-core";
import { audioStart, isMusicFile, readTags, readTailTags, type MusicTags } from "./tags";
import { artistPhoto, artistPhotoPath } from "./photo.server";
import { askEverywhere, gatherArtist, plainStory, type ArtistAll, type ArtistOrigin, type Release } from "./sources";
import { artistKey, type ArtistFacts } from "./wiki";

/** One visit reads a few files and asks about a few musicians: the page calls again while something is left. */
const FILES = 10, ASKED = 8, AT_ONCE = 4, BUDGET_MS = 8_000, HEAD = 196_608, MAX = 5_000;
const busy = new Set<string>();

export type Found = { id: string; src: string; name: string; mime: string; bytes: number };

export async function filesOf(userId: string): Promise<Found[]> {
  const sql = await getSql();
  const [disk, mega] = await Promise.all([
    sql<{ id: string; name: string; mime: string; bytes: number }>`select id, name, mime, bytes from disk_files where user_id = ${userId} and kind = 'audio' order by created_at desc limit ${MAX}`,
    sql<{ id: string; name: string; mime: string; bytes: string }>`select id, name, mime, bytes::text as bytes from mega_entries where user_id = ${userId} and kind = 'file' and status = 'ok'
      and (mime like 'audio/%' or name ~* '\\.(mp3|m4a|flac|ogg|opus|wav|aac)$') order by created_at desc limit ${MAX}`,
  ]);
  return [...disk.map((row) => ({ ...row, src: `/api/disk/${row.id}` })), ...mega.map((row) => ({ ...row, bytes: Number(row.bytes), src: `/api/mega/${row.id}?view=1` }))].filter((row) => isMusicFile(row.name, row.mime) && !/^(?:voice|audio|голос)[\s_-]?\d*\.(?:webm|ogg|opus|m4a)$/i.test(row.name));
}

/** Bytes [from, to) of a file of this person. */
async function part(userId: string, file: Found, from: number, to: number): Promise<Uint8Array> {
  const id = file.src.slice(file.src.lastIndexOf("/") + 1).split("?")[0]!;
  if (!DISK_ID.test(id)) return new Uint8Array();
  if (file.src.startsWith("/api/music/")) return (await import("./song-store.server")).songBytes(id, file.bytes, from, Math.min(to, file.bytes));
  if (file.src.startsWith("/api/disk/")) {
    const sql = await getSql();
    // The file lies as base64: four letters hold three bytes.
    const first = Math.floor(from / 3);
    const [row] = await sql<{ data: string }>`select substr(data, ${first * 4 + 1}::int, ${(Math.ceil(to / 3) - first) * 4}::int) as data from disk_files where id = ${id} and user_id = ${userId}`;
    return new Uint8Array(Buffer.from(row?.data ?? "", "base64")).subarray(from - first * 3);
  }
  const { readMegaDownload } = await import("@/lib/social/mega");
  const { response } = await readMegaDownload(userId, id, { start: from, end: Math.min(to, file.bytes) - 1 });
  if (!response.body) return new Uint8Array();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (size < to - from) { const next = await reader.read(); if (next.done) break; chunks.push(next.value); size += next.value.byteLength; }
  } finally { void reader.cancel().catch(() => undefined); }
  return new Uint8Array(Buffer.concat(chunks)).subarray(0, to - from);
}

export async function tagsOf(userId: string, file: Found): Promise<MusicTags> {
  const head = await part(userId, file, 0, Math.min(file.bytes, HEAD));
  let tags = readTags(head);
  // A big cover pushes the names out of the first part; an m4a may keep them at the very end.
  if (!tags.title && !tags.artist) {
    const span = Math.min(audioStart(head), 1_200_000);
    if (span > head.length) tags = readTags(await part(userId, file, 0, Math.min(file.bytes, span + 4_096)));
    else if (/\.(?:m4a|mp4|aac)$/i.test(file.name) && file.bytes > HEAD) tags = readTailTags(await part(userId, file, Math.max(0, file.bytes - 700_000), file.bytes));
  }
  return tags;
}

/** Music of this person alone: what an administrator gave to the catalogue belongs to the music of VVVion. */
export async function tracksOf(userId: string): Promise<LibraryTrack[]> {
  const sql = await getSql();
  return sql<LibraryTrack>`select src, file, title, artist, album, genre, seconds from music_tracks where user_id = ${userId}
    and not exists (select 1 from music_catalog c where music_tracks.src = '/api/mega/' || c.entry_id || '?view=1') order by added_at desc, src limit ${MAX * 2}`;
}
export async function knownOf(tracks: readonly LibraryTrack[]): Promise<KnownArtist[]> {
  const keys = [...new Set(tracks.flatMap((track) => splitArtists(track.artist).map(artistKey)))].filter(Boolean);
  if (!keys.length) return [];
  const sql = await getSql();
  const rows = await sql<KnownArtist & { photo: boolean; at: string }>`select key, title, image, genres, found, left(about, 180) as about, photo <> '' as photo, coalesce(extract(epoch from photo_at), 0)::bigint::text as at from music_artists where key = any(${keys}::text[])`;
  return rows.map(({ photo, at, ...row }) => ({ ...row, found: row.found, image: photo || row.image ? artistPhotoPath(row.key, photo ? at : "") : "" }));
}
/** Musicians nobody has asked about, or asked long ago and found no face. The most frequent first, a few at a time, each with the photo. */
export async function meetArtists(tracks: readonly LibraryTrack[], until: number): Promise<number> {
  const count = new Map<string, { name: string; n: number }>();
  for (const track of tracks) for (const name of splitArtists(track.artist)) { const key = artistKey(name); if (key) count.set(key, { name: count.get(key)?.name ?? name, n: (count.get(key)?.n ?? 0) + 1 }); }
  if (!count.size) return 0;
  const sql = await getSql();
  const settled = await sql<{ key: string }>`select key from music_artists where key = any(${[...count.keys()]}::text[]) and enriched_at is not null and ((own or photo <> '') and about <> '' or checked_at > now() - interval '7 days')`;
  for (const row of settled) count.delete(row.key);
  const asked = [...count].sort((a, b) => b[1].n - a[1].n);
  let done = 0;
  for (let from = 0; from < Math.min(ASKED, asked.length) && Date.now() < until; from += AT_ONCE) {
    const met = await Promise.all(asked.slice(from, Math.min(ASKED, from + AT_ONCE)).map(([key, { name }]) =>
      artistFacts(name).then(async (facts) => { if (facts?.image) await artistPhoto(key).catch(() => null); return true; }, () => false)));
    done += met.filter(Boolean).length;
    if (!met.some(Boolean)) break;
  }
  // When nobody answers the music is ready anyway; the next visit asks again.
  return done ? Math.max(0, asked.length - done) : 0;
}

/** Reads what is new, forgets what was deleted. Returns how much is still left. */
export async function scanLibrary(userId: string): Promise<{ left: number; total: number }> {
  const sql = await getSql();
  const [files, have] = await Promise.all([filesOf(userId), sql<{ src: string; file: string }>`select src, file from music_tracks where user_id = ${userId}`]);
  const names = new Map(have.map((row) => [row.src, row.file]));
  const alive = new Set(files.map((file) => file.src));
  const gone = have.filter((row) => !alive.has(row.src)).map((row) => row.src);
  if (gone.length) await sql`delete from music_tracks where user_id = ${userId} and src = any(${gone}::text[])`;
  const fresh = files.filter((file) => !names.has(file.src));
  let left = fresh.length;
  if (busy.has(userId)) return { left, total: files.length };
  busy.add(userId);
  const until = Date.now() + BUDGET_MS;
  try {
    for (const file of fresh.slice(0, FILES)) {
      if (Date.now() > until) break;
      const tags = await tagsOf(userId, file).catch(() => null);
      const { title, artist } = named({ title: tags?.title ?? "", artist: tags?.artist ?? "", file: file.name });
      const clip = (value: string | undefined, size = 180) => (value ?? "").replace(/\0/g, "").replace(/\s+/g, " ").trim().slice(0, size);
      await sql`insert into music_tracks (user_id, src, file, title, artist, album, genre, seconds)
        values (${userId}, ${file.src}, ${clip(file.name)}, ${clip(title)}, ${clip(artist)}, ${clip(tags?.album)}, ${clip(tags?.genre, 80)}, ${Math.min(86_400, Math.round(tags?.duration ?? 0))})
        on conflict (user_id, src) do nothing`;
      left -= 1;
    }
    return { left: left + await meetArtists(await tracksOf(userId), until), total: files.length };
  } finally { busy.delete(userId); }
}

export async function libraryOf(userId: string): Promise<Library> {
  const sql = await getSql();
  const [tracks, files, read] = await Promise.all([tracksOf(userId), filesOf(userId), sql<{ src: string }>`select src from music_tracks where user_id = ${userId}`]);
  const seen = new Set(read.map((track) => track.src));
  const library = buildLibrary(tracks, await knownOf(tracks), files.filter((file) => !seen.has(file.src)).length);
  return { ...library, artists: likedFirst(library.artists, await likedArtists(userId)) };
}

export async function likedArtists(userId: string): Promise<Set<string>> {
  const sql = await getSql();
  return new Set((await sql<{ key: string }>`select key from music_artist_likes where user_id = ${userId} order by added_at desc limit 500`).map((row) => row.key));
}
export async function likeArtist(userId: string, name: unknown, on: boolean): Promise<{ liked: boolean }> {
  const key = typeof name === "string" ? artistKey(name.slice(0, 120)) : "";
  if (!key) throw new Error("Имя слишком короткое");
  const sql = await getSql();
  if (on) await sql`insert into music_artist_likes (user_id, key) select ${userId}, ${key} where (select count(*) from music_artist_likes where user_id = ${userId}) < 500 on conflict do nothing`;
  else await sql`delete from music_artist_likes where user_id = ${userId} and key = ${key}`;
  return { liked: on };
}

export function libraryPick(input: unknown): LibraryPick {
  const row = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const word = (value: unknown) => (typeof value === "string" && value.length <= 140 ? value : "");
  if (word(row.artist)) return { artist: word(row.artist) };
  if (word(row.album)) return { album: word(row.album) };
  if (word(row.mix)) return { mix: word(row.mix) };
  return { all: true };
}

export async function librarySongs(userId: string, pick: LibraryPick): Promise<ListSong[]> {
  const sql = await getSql();
  const [tracks, liked] = await Promise.all([tracksOf(userId), sql<{ src: string }>`select i.src from music_list_items i join music_lists l on l.id = i.list_id where l.user_id = ${userId} and l.kind = 'liked'`]);
  const day = new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 10);
  const loved = "mix" in pick && pick.mix === "day" ? await likedArtists(userId) : undefined;
  return dressed(pickSongs(tracks, await knownOf(tracks), pick, new Set(liked.map((row) => row.src)), day, loved).slice(0, 1_000), tracks, pick);
}

type Known = ArtistFacts & { found: boolean; fans: number; albums: number; releases: Release[]; origin: ArtistOrigin; agent: boolean; agentOwn?: boolean | null };
const KNOWN = "title, about, url, image, genres, found, fans, albums, releases, origin, coalesce(agent_own, agent) as agent, agent_own as \"agentOwn\"";
const asking = new Map<string, Promise<Known | null>>();
/** From the table, or from the open catalogues. What is missing is asked again in a week, the rest once in a month without making anyone wait. */
export async function artistFacts(name: string): Promise<Known | null> {
  const key = artistKey(name);
  if (!key) return null;
  const sql = await getSql();
  const [row] = await sql.query<Known & { settled: boolean; fresh: boolean; enriched: boolean }>(`select ${KNOWN}, ((own or photo <> '') and about <> '' or checked_at > now() - interval '7 days') as settled,
    coalesce(enriched_at > now() - interval '30 days', false) as fresh, enriched_at is not null as enriched from music_artists where key = $1`, [key]);
  if (row?.settled && row.fresh) return row;
  let job = asking.get(key);
  if (!job) { job = askArtist(key, name).finally(() => asking.delete(key)); job.catch(() => undefined); asking.set(key, job); }
  if (!row?.settled) return job;
  return row.enriched ? row : Promise.race([job.catch(() => row), new Promise<Known>((done) => setTimeout(() => done(row), 4_000))]);
}
async function askArtist(key: string, name: string): Promise<Known | null> {
  const sql = await getSql();
  const facts: ArtistAll | null = await gatherArtist(name, askEverywhere);
  const next = { title: facts?.title ?? name.slice(0, 120), about: facts?.about ?? "", url: facts?.url ?? "", image: facts?.image ?? "", genres: facts?.genres ?? [], found: Boolean(facts), fans: facts?.fans ?? 0, albums: facts?.albums ?? 0, releases: facts?.releases ?? [], origin: facts?.origin ?? {}, agent: facts?.agent === true };
  // Nobody could say about the register: what was known before stays.
  const unsure = facts?.agent === null;
  await sql`insert into music_artists (key, name, title, about, url, image, genres, found, fans, albums, spare, releases, origin, agent, enriched_at, checked_at)
    values (${key}, ${name.slice(0, 120)}, ${next.title}, ${next.about}, ${next.url}, ${next.image}, ${JSON.stringify(next.genres)}::jsonb, ${next.found}, ${next.fans}, ${next.albums}, ${JSON.stringify(facts?.spare ?? [])}::jsonb, ${JSON.stringify(next.releases)}::jsonb, ${JSON.stringify(next.origin)}::jsonb, ${next.agent}, now() - ${facts?.partial ? 29 : 0}::int * interval '1 day', now() - ${facts?.partial ? 156 : 0}::int * interval '1 hour')
    on conflict (key) do update set title = case when music_artists.own then music_artists.title else excluded.title end, about = case when excluded.about = '' or music_artists.own and music_artists.about <> '' then music_artists.about else excluded.about end, url = case when excluded.url = '' then music_artists.url else excluded.url end, image = case when excluded.image = '' or music_artists.own and music_artists.image <> '' then music_artists.image else excluded.image end,
      genres = case when music_artists.own and music_artists.genres <> '[]'::jsonb or excluded.genres = '[]'::jsonb then music_artists.genres else excluded.genres end, found = excluded.found or music_artists.found, fans = greatest(excluded.fans, case when ${Boolean(facts?.partial)} then music_artists.fans else 0 end), albums = greatest(excluded.albums, case when ${Boolean(facts?.partial)} then music_artists.albums else 0 end), spare = excluded.spare, checked_at = excluded.checked_at, enriched_at = excluded.enriched_at,
      releases = case when excluded.releases = '[]'::jsonb then music_artists.releases else excluded.releases end, origin = case when excluded.origin = '{}'::jsonb then music_artists.origin else excluded.origin end, agent = case when ${unsure} then music_artists.agent else excluded.agent end, photo_at = case when music_artists.photo = '' then null else music_artists.photo_at end`;
  const [kept] = await sql.query<Known>(`select ${KNOWN} from music_artists where key = $1`, [key]);
  return kept ?? next;
}

/** A song on the card: with the album, the year it came out and how long it is. */
export type CardSong = ListSong & { album?: string; year?: number; seconds?: number };
/** A card of a musician with the songs of VVVion and those the person has. The photo is taken before the answer, so the card opens whole. */
export async function artistOf(userId: string, name: string, lang: "ru" | "en" | "kk" = "ru") {
  const key = artistKey(name);
  const { catalogRows, catalogSongs } = await import("./catalog.server");
  const [online, facts, mine, ours, hearts, rows, own] = await Promise.all([
    Promise.race([import("./yandex.server").then((yandex) => yandex.yandexArtistSongs(userId, name)).catch(() => []), new Promise<YandexSong[]>((done) => setTimeout(() => done([]), 8_000))]),
    artistFacts(name).catch(() => null), librarySongs(userId, { artist: key }), catalogSongs({ artist: key }).catch(() => []), likedArtists(userId), catalogRows().catch(() => []), tracksOf(userId)]);
  const sql = await getSql();
  if (facts?.image) await Promise.race([artistPhoto(key).catch(() => null), new Promise((done) => setTimeout(done, 5_000))]);
  const [face] = facts?.image ? await sql<{ at: string }>`select case when photo <> '' then coalesce(extract(epoch from photo_at), 1)::bigint::text else '' end as at from music_artists where key = ${key}` : [];
  const years = new Map((facts?.releases ?? []).map((row) => [artistKey(row.title), row.year]));
  const tracks = new Map([...rows, ...own].map((row) => [row.src, row]));
  const full = (song: ListSong): CardSong => {
    const track = tracks.get(song.src);
    // A single has no album in its tags, but it stands among the releases under its own name.
    const year = years.get(artistKey(track?.album ?? "")) ?? years.get(artistKey(song.title));
    return { ...song, ...(track?.album ? { album: track.album } : {}), ...(year ? { year } : {}), ...(track?.seconds ? { seconds: track.seconds } : {}) };
  };
  const popular = [...ours].sort((a, b) => (b.plays ?? 0) - (a.plays ?? 0));
  // "image" is the first address found, for the earlier versions of the app; "photo" is ours.
  return { key, title: facts?.title || name, text: facts?.about ?? "", /** Dry facts, when nobody has written a story. */ line: facts && !facts.about ? plainStory(facts.origin, lang) : "", url: facts?.url ?? "", image: facts?.image ?? "", photo: face?.at ? artistPhotoPath(key, face.at) : "", genres: facts?.genres ?? [], fans: facts?.fans ?? 0, albums: facts?.albums ?? 0,
    /** In the register of foreign agents of the Ministry of Justice of Russia: the law asks to say so. */ agent: facts?.agent === true, /** What an administrator said about it. */ agentBy: facts?.agentOwn === true ? "yes" as const : facts?.agentOwn === false ? "no" as const : "auto" as const, liked: hearts.has(key), songs: [...popular.map(full), ...mine.map(full), ...withoutDoubles([...popular, ...mine], online)], mine: mine.length };
}
