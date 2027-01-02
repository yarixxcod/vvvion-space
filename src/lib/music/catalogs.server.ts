import { getSql } from "@/lib/db";
import { artistKey } from "./wiki";
import { splitArtists } from "./artists";
import type { LibraryTrack } from "./library-core";
import type { ListSong } from "./list-core";
import { withoutDoubles, type YandexFace } from "./yandex-core";

/**
 * Where music comes from. The uploaded songs are always here; a connected catalogue adds to them, and the wave, the disc jockey, the search
 * and the assistant know only this file. Another service is one more object in CONNECTED.
 */
export type OnlineSong = ListSong & { seconds?: number; album?: string; year?: number };
type SongSource = {
  /** Songs of the source have this beginning of the address. */
  src: string;
  on(userId: string): Promise<boolean>;
  find(userId: string, text: string): Promise<{ songs: OnlineSong[]; artists: YandexFace[] }>;
  artist(userId: string, name: string): Promise<OnlineSong[]>;
  near(userId: string, id: string): Promise<OnlineSong[]>;
  popular(userId: string): Promise<OnlineSong[]>;
};
const yandex = () => import("./yandex.server");
const CONNECTED: SongSource[] = [{
  src: "/api/yandex/",
  on: async (userId) => (await yandex()).yandexOn(userId),
  find: async (userId, text) => (await yandex()).yandexSearch(userId, text),
  artist: async (userId, name) => (await yandex()).yandexArtistSongs(userId, name),
  near: async (userId, id) => (await yandex()).yandexNear(userId, id),
  popular: async (userId) => (await yandex()).yandexPopular(userId),
}];
const none = () => [];
/** The number of a song in a connected catalogue, or nothing for an uploaded one. */
export const onlineId = (src: string) => { const source = CONNECTED.find((one) => src.startsWith(one.src)); return source ? src.slice(source.src.length) : ""; };

export async function sourceOf(userId: string): Promise<SongSource | null> {
  for (const source of CONNECTED) if (await source.on(userId).catch(() => false)) return source;
  return null;
}
export const plainSong = ({ src, file, title, artist, art }: ListSong): ListSong => ({ src, file, title, artist, ...(art ? { art } : {}) });
const once = <T extends { src: string }>(rows: readonly T[]): T[] => { const seen = new Set<string>(); return rows.filter((row) => !seen.has(row.src) && Boolean(seen.add(row.src))); };
/** One song stands once, even when it comes from two places. The first place wins. */
export const merged = (own: readonly ListSong[], more: readonly ListSong[]): ListSong[] => once([...own, ...withoutDoubles(own, more)]);
const shuffled = <T,>(rows: readonly T[]): T[] => { const next = [...rows]; for (let i = next.length - 1; i > 0; i -= 1) { const j = Math.floor(Math.random() * (i + 1)); [next[i], next[j]] = [next[j]!, next[i]!]; } return next; };

/** Uploaded songs that hold every word. */
export function ownFound(tracks: readonly LibraryTrack[], text: string, size = 30): ListSong[] {
  const plain = (value: string) => value.toLocaleLowerCase("ru").replace(/ё/g, "е");
  const words = plain(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  if (!words.length) return [];
  return tracks.filter((track) => { const line = plain(`${track.title} ${track.artist} ${track.album} ${track.file}`); return words.every((word) => line.includes(word)); }).slice(0, size).map(plainSong);
}

/** The one search of the music: uploaded songs first, then the catalogue, without doubles. */
export async function findMusic(userId: string, raw: unknown): Promise<{ songs: ListSong[]; artists: YandexFace[]; trouble: string }> {
  const text = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim().slice(0, 100) : "";
  if (text.length < 2) return { songs: [], artists: [], trouble: "" };
  const [{ tracks }, source] = await Promise.all([import("./now.server").then(({ tasteOf }) => tasteOf(userId)), sourceOf(userId)]);
  const own = ownFound(tracks, text);
  let trouble = "";
  const online = source ? await source.find(userId, text).catch((error: unknown) => { trouble = error instanceof Error ? error.message : ""; return { songs: [], artists: [] }; }) : { songs: [], artists: [] };
  const key = artistKey(text), have = new Set(online.artists.map((row) => artistKey(row.name)));
  const { knownOf } = await import("./library.server");
  const mine = key ? (await knownOf(tracks.filter((track) => artistKey(track.artist).includes(key)).slice(0, 200))).filter((row) => row.key.includes(key) && !have.has(row.key)).slice(0, 8).map((row) => ({ name: row.title, image: row.image })) : [];
  return { songs: merged(own, online.songs.map(plainSong)), artists: [...mine, ...online.artists].slice(0, 10), trouble };
}

/** Everything of one musician, uploaded and from the catalogue. */
export async function songsBy(userId: string, name: string, tracks: readonly LibraryTrack[]): Promise<ListSong[]> {
  const key = artistKey(name), source = await sourceOf(userId);
  const own = tracks.filter((track) => splitArtists(track.artist).some((one) => artistKey(one) === key)).map(plainSong);
  return merged(own, source ? (await source.artist(userId, name).catch(none)).map(plainSong) : []);
}

/** Songs around those that are dear here. Likes of an outside account are not asked about. */
export async function onlineWave(userId: string, fresh: ReadonlySet<string>, size: number, start?: string): Promise<ListSong[]> {
  const source = await sourceOf(userId);
  if (!source) return [];
  const sql = await getSql();
  const [liked, heard] = await Promise.all([
    sql<{ src: string; artist: string }>`select i.src, i.artist from music_list_items i join music_lists l on l.id = i.list_id where l.user_id = ${userId} and l.kind = 'liked' order by i.id desc limit 300`,
    sql<{ src: string; artist: string }>`select src, artist from music_plays where user_id = ${userId} and times > 1 order by last_at desc limit 100`,
  ]);
  const rows = [...liked, ...liked, ...heard];
  const ids = [...new Set(rows.filter((row) => row.src.startsWith(source.src)).map((row) => row.src.slice(source.src.length)))];
  const singers = [...new Set(rows.flatMap((row) => splitArtists(row.artist)))];
  const seeds = start ? [start] : shuffled(ids).slice(0, 4);
  const parts = await Promise.all([
    ...seeds.map((id) => source.near(userId, id).catch(none)),
    ...(start ? [] : shuffled(singers).slice(0, seeds.length > 2 ? 1 : 3)).map((name) => source.artist(userId, name).then(shuffled).catch(none)),
  ]);
  const close = once(shuffled(parts.flatMap((part) => part.slice(0, 25))));
  const pool = close.length >= 8 ? close : once([...close, ...shuffled(await source.popular(userId).catch(none))]);
  const unheard = pool.filter((song) => !fresh.has(song.src));
  return apart((unheard.length >= 5 ? unheard : pool).slice(0, size).map(plainSong));
}
/** The same voice does not sing twice in a row while another one waits. */
function apart(songs: ListSong[]): ListSong[] {
  const left = [...songs], out: ListSong[] = [];
  while (left.length) { const last = artistKey(out.at(-1)?.artist ?? ""), at = left.findIndex((song) => artistKey(song.artist) !== last); out.push(...left.splice(Math.max(0, at), 1)); }
  return out;
}

const AT_ONCE = 5;
/** Songs a model has named, as the catalogue knows them. What is not found under this name is left out. */
export async function songsNamed(userId: string, names: readonly { artist: string; title: string }[]): Promise<ListSong[]> {
  const source = await sourceOf(userId);
  if (!source) return [];
  const out: (ListSong | null)[] = names.map(() => null);
  let next = 0;
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    while (next < names.length) {
      const at = next; next += 1;
      const { artist, title } = names[at]!, who = artistKey(artist), what = artistKey(title);
      const found = await source.find(userId, `${artist} ${title}`).catch(() => null);
      const song = found?.songs.find((row) => { const key = artistKey(row.title); return artistKey(row.artist).includes(who) && (key.startsWith(what) || what.startsWith(key)); });
      if (song) out[at] = plainSong(song);
    }
  }));
  return once(out.filter((song) => song !== null));
}
