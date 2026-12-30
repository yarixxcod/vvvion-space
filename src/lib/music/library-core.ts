import { splitArtists } from "./artists.ts";
import { artistKey } from "./wiki.ts";
import type { ListSong } from "./list-core.ts";

/** Playlists that make themselves from the tags and from what the open catalogues know. No database here: the arithmetic is tested alone. */
export type LibraryTrack = { src: string; file: string; title: string; artist: string; album: string; genre: string; seconds: number };
export type LibraryArtist = { key: string; name: string; count: number; image: string; genres: string[]; /** A line or two for the card in the list. */ about: string };
export type LibraryAlbum = { key: string; name: string; artist: string; count: number; src: string };
export type LibraryMix = { id: string; name: string; count: number };
export type Library = { total: number; left: number; artists: LibraryArtist[]; albums: LibraryAlbum[]; mixes: LibraryMix[] };
export type KnownArtist = { key: string; title: string; /** Our own address of the photo, or nothing. */ image: string; genres: string[]; found: boolean; about?: string };
export type LibraryPick = { all: true } | { artist: string } | { album: string } | { mix: string };

const MIX_SIZE = 50;
const LEAST = 3;

/** "Artist - Song.mp3" without tags still says who sings. */
export function named(track: { title: string; artist: string; file: string }): { title: string; artist: string } {
  if (track.artist || track.title) return { title: track.title || bare(track.file), artist: track.artist };
  const parts = /^(?:\d{1,3}[.)\s_-]+)?(.{2,80}?)\s+[-–—]\s+(.{1,120})$/.exec(bare(track.file).replace(/_/g, " "));
  return parts ? { artist: parts[1]!.trim(), title: parts[2]!.trim() } : { title: bare(track.file), artist: "" };
}
const bare = (file: string) => file.replace(/\.[a-z0-9]{2,5}$/i, "").trim() || file;

const singers = (track: LibraryTrack) => splitArtists(track.artist).map((name) => ({ name, key: artistKey(name) })).filter((item) => item.key);
const albumKey = (track: LibraryTrack) => (track.album ? artistKey(track.album) : "");
const tidyGenre = (value: string) => value.toLocaleLowerCase("ru").replace(/\s*(?:музыка|music)$/i, "").replace(/\s+/g, " ").trim();

function genresOf(track: LibraryTrack, known: Map<string, KnownArtist>): string[] {
  const own = track.genre.split(/[;,/]/).map(tidyGenre).filter((item) => item.length > 2 && !/^(?:other|unknown|genre|\(?\d+\)?|прочее|другое)$/.test(item));
  return [...new Set([...own, ...singers(track).flatMap(({ key }) => (known.get(key)?.genres ?? []).map(tidyGenre))])].filter(Boolean);
}

/** The same order for one day and another one tomorrow. */
export function daily<T extends { src: string }>(rows: readonly T[], day: string): T[] {
  const score = (text: string) => { let hash = 2_166_136_261; for (let i = 0; i < text.length; i += 1) hash = Math.imul(hash ^ text.charCodeAt(i), 16_777_619); hash ^= hash >>> 15; hash = Math.imul(hash, 0x85ebca6b); return (hash ^ (hash >>> 13)) >>> 0; };
  return rows.map((row) => ({ row, at: score(`${day}|${row.src}`) })).sort((a, b) => a.at - b.at).map(({ row }) => row);
}

/** Musicians with a heart stand first; the order is otherwise kept. */
export const likedFirst = <T extends { key: string }>(rows: readonly T[], hearts: ReadonlySet<string>): T[] => [...rows.filter((row) => hearts.has(row.key)), ...rows.filter((row) => !hearts.has(row.key))];

/** Songs of an album wear one cover, that of its first track, as the card of the album does. Elsewhere it is a spare for those without their own, and then the cover of a playlist. */
export function dressed(rows: readonly LibraryTrack[], tracks: readonly LibraryTrack[], pick: LibraryPick, lists: ReadonlyMap<string, string> = new Map()): ListSong[] {
  const leads = new Map<string, string>();
  for (const track of tracks) { const album = albumKey(track); if (album && !leads.has(album)) leads.set(album, track.src); }
  return rows.map((track) => {
    const { src, file, title, artist } = track;
    const lead = leads.get(albumKey(track)) ?? "";
    if ("album" in pick) return { src, file, title, artist, art: lead };
    const spare = lead && lead !== src ? lead : lists.get(src) ?? "";
    return { src, file, title, artist, ...(spare ? { spare } : {}) };
  });
}

export function buildLibrary(tracks: readonly LibraryTrack[], artists: readonly KnownArtist[], left = 0): Library {
  const known = new Map(artists.map((item) => [item.key, item]));
  const people = new Map<string, LibraryArtist>();
  const albums = new Map<string, LibraryAlbum>();
  const genres = new Map<string, number>();
  for (const track of tracks) {
    for (const { key, name } of singers(track)) {
      const row = people.get(key);
      if (row) row.count += 1;
      else { const fact = known.get(key); people.set(key, { key, name: fact?.found && fact.title ? fact.title : name, count: 1, image: fact?.image ?? "", genres: (fact?.genres ?? []).slice(0, 3), about: fact?.about ?? "" }); }
    }
    const album = albumKey(track);
    if (album) { const row = albums.get(album); if (row) row.count += 1; else albums.set(album, { key: album, name: track.album, artist: track.artist, count: 1, src: track.src }); }
    for (const genre of genresOf(track, known)) genres.set(genre, (genres.get(genre) ?? 0) + 1);
  }
  const big = <T extends { count: number }>(rows: T[]) => rows.sort((a, b) => b.count - a.count);
  const mixes: LibraryMix[] = tracks.length >= 8 ? [{ id: "day", name: "", count: Math.min(MIX_SIZE, tracks.length) }] : [];
  // A genre of the whole library is not a choice.
  for (const { name, count } of big([...genres].map(([name, count]) => ({ name, count }))).filter((row) => row.count >= LEAST && row.count < tracks.length * 0.9).slice(0, 10)) mixes.push({ id: `genre:${name}`, name, count: Math.min(MIX_SIZE * 4, count) });
  return { total: tracks.length, left, artists: big([...people.values()]).slice(0, 60), albums: big([...albums.values()]).filter((row) => row.count >= LEAST).slice(0, 30), mixes };
}

export function pickSongs(tracks: readonly LibraryTrack[], artists: readonly KnownArtist[], pick: LibraryPick, liked: ReadonlySet<string>, day: string, hearts: ReadonlySet<string> = new Set()): LibraryTrack[] {
  if ("all" in pick) return [...tracks];
  if ("artist" in pick) return tracks.filter((track) => singers(track).some(({ key }) => key === pick.artist));
  if ("album" in pick) return tracks.filter((track) => albumKey(track) === pick.album).sort((a, b) => a.file.localeCompare(b.file, "ru", { numeric: true }));
  if (pick.mix === "day") {
    // Half of the mix is around what the person liked, the rest is a surprise.
    const loved = new Set([...hearts, ...tracks.filter((track) => liked.has(track.src)).flatMap((track) => singers(track).map(({ key }) => key))]);
    const near = daily(tracks.filter((track) => singers(track).some(({ key }) => loved.has(key))), day).slice(0, MIX_SIZE / 2);
    const taken = new Set(near.map((track) => track.src));
    return daily([...near, ...daily(tracks.filter((track) => !taken.has(track.src)), day).slice(0, MIX_SIZE - near.length)], `${day}!`);
  }
  const genre = /^genre:(.+)$/.exec(pick.mix)?.[1];
  const known = new Map(artists.map((item) => [item.key, item]));
  return genre ? daily(tracks.filter((track) => genresOf(track, known).includes(genre)), day).slice(0, MIX_SIZE * 4) : [];
}
