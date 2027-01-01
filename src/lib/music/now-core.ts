import { isLive } from "../radio/stations.ts";
import { listSrc, type ListSong } from "./list-core.ts";
import { splitArtists } from "./artists.ts";
import { artistKey } from "./wiki.ts";

/** What plays now, the same for every device of a person. No database here: the rules are tested alone. */
export type NowState = { device: string; name: string; playing: boolean; wave: boolean; index: number; at: number; length: number; mark: string; items: ListSong[]; /** Changes with every report. */ stamp: string };
export type NowInput = Omit<NowState, "items" | "stamp"> & { /** The person has just pressed play here. */ begin: boolean; /** Null: the queue is the one with the same mark. */ items: ListSong[] | null };

/** What may be pressed on one device for the one that plays. */
export type NowAsk = { do: "pause" | "next" | "back" | "seek" | "jump" | "add"; at: number; /** For "add": what goes into the queue, right after this song when "at" is 1. */ items?: ListSong[] };
export function nowAsk(input: unknown): NowAsk {
  const row = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const word = (["pause", "next", "back", "seek", "jump", "add"] as const).find((item) => item === row.do);
  if (!word) throw new Error("Действие не найдено");
  if (word !== "add") return { do: word, at: whole(row.at, 864e5) };
  const items = queueSongs(row.items).slice(0, 100);
  if (!items.length) throw new Error("Нечего добавить в очередь");
  return { do: word, at: whole(row.at, 1), items };
}
/** A press older than this is not carried out: the person has already forgotten it. */
export const ASK_MS = 20_000;
/** So long after the last look a device is thought to be followed. */
export const WATCH_MS = 15_000;

export const QUEUE_MAX = 300;
/** A device that has said nothing for so long does not play any more. */
export const QUIET_MS = 45_000;

const line = (value: unknown, size: number) => (typeof value === "string" ? value.replace(/[\0\s]+/g, " ").trim().slice(0, size) : "");
const whole = (value: unknown, top: number) => { const number = Math.round(Number(value)); return Number.isFinite(number) ? Math.min(top, Math.max(0, number)) : 0; };
const ART = /^\/api\/(?:music\/cover|link-preview)\?[^\s#"'<>]{1,1500}$/;
/** A picture of the site or a song whose own cover is worn. */
export const artSrc = (value: unknown): string => (typeof value === "string" && ART.test(value) ? value : listSrc(value) ?? "");

export function queueSongs(value: unknown): ListSong[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, QUEUE_MAX).flatMap((raw) => {
    const row = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
    const src = typeof row.src === "string" && isLive(row.src) ? row.src : listSrc(row.src);
    const file = line(row.file, 180);
    if (!src || !file) return [];
    const art = artSrc(row.art), spare = artSrc(row.spare);
    return [{ src, file, title: line(row.title, 180), artist: line(row.artist, 180), ...(art ? { art } : {}), ...(spare ? { spare } : {}) }];
  });
}

export function nowInput(input: unknown): NowInput {
  const row = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const device = line(row.device, 64);
  if (!/^[\w-]{8,64}$/.test(device)) throw new Error("Устройство не названо");
  const items = Array.isArray(row.items) ? queueSongs(row.items) : null;
  if (items && !items.length) throw new Error("В очереди нет песен, которые можно продолжить");
  return { device, name: line(row.name, 60), playing: row.playing === true, wave: row.wave === true, begin: row.begin === true, index: whole(row.index, items ? items.length - 1 : QUEUE_MAX), at: whole(row.at, 864e5), length: whole(row.length, 864e5), mark: line(row.mark, 40), items };
}

/** Sound comes from one place: a report of another device waits while the first one plays, unless the person pressed play there. */
export function taken(now: { device: string; playing: boolean; age: number } | null, input: { device: string; begin: boolean }): boolean {
  return now !== null && now.device !== input.device && now.playing && now.age < QUIET_MS && !input.begin;
}
/** Where the song is at this moment, when it goes on playing somewhere. */
export const placeNow = (row: { at: number; length: number; playing: boolean; age: number }) => {
  const at = row.at + (row.playing && row.age < QUIET_MS ? row.age : 0);
  return row.length > 0 ? Math.min(at, Math.max(0, row.length - 1_000)) : at;
};

export type WaveTaste = { /** Songs with a heart. */ liked: ReadonlySet<string>; /** Musicians with a heart or heard often. */ dear: ReadonlySet<string>; /** Heard lately or already in the queue. */ fresh: ReadonlySet<string> };
/** The endless wave: near to what the person loves, with surprises, never the same voice twice in a row. */
export function wavePick<T extends { src: string; artist: string }>(tracks: readonly T[], taste: WaveTaste, size: number, random: () => number = Math.random): T[] {
  const seen = new Set<string>();
  const rows = tracks.flatMap((track) => {
    if (seen.has(track.src)) return [];
    seen.add(track.src);
    const singers = splitArtists(track.artist).map(artistKey);
    const weight = (1 + (taste.liked.has(track.src) ? 2 : 0) + (singers.some((key) => taste.dear.has(key)) ? 3 : 0)) * (taste.fresh.has(track.src) ? 0.02 : 1);
    return [{ track, singer: singers[0] ?? "", order: -Math.log(1 - random()) / weight }];
  }).sort((a, b) => a.order - b.order);
  const out: T[] = [];
  let last = "";
  while (rows.length && out.length < size) {
    const at = Math.max(0, rows.findIndex((row) => !row.singer || row.singer !== last));
    const [row] = rows.splice(at, 1);
    out.push(row!.track);
    last = row!.singer;
  }
  return out;
}
