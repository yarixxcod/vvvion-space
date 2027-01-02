import type { ListSong } from "./list-core";
import { FILES } from "./online-hosts.ts";

/** What is needed of a track of the third-party API; the library fills far more. */
export type OnlineTrack = {
  id?: string | number; realId?: string | number; title?: string; version?: string; available?: boolean; durationMs?: number; coverUri?: string; ogImage?: string;
  artists?: { name?: string }[]; albums?: { title?: string; year?: number; genre?: string; coverUri?: string; ogImage?: string }[];
};
export type OnlineSong = ListSong & { seconds?: number; album?: string; year?: number };
export type OnlineFace = { name: string; image: string };
export type OnlineState = { connected: boolean; shown: boolean; login: string; plus: boolean; trouble: string; waiting: boolean };

export const ONLINE_SRC = "/api/online/";
export const isOnlineSrc = (src: string) => src.startsWith(ONLINE_SRC);
export const isTrackId = (value: unknown): value is string => typeof value === "string" && /^\d{1,14}$/.test(value);
const clean = (value: unknown, size = 180) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, size) : "");

/** The address of a picture with a place for its size. It comes with and without "https://", and from several hosts of the service. */
export function pictureAddress(uri: unknown, side: number): string {
  const text = clean(uri, 600).replace(/^(?:https?:)?\/\//, "");
  if (!text) return "";
  const url = onlineLink(`https://${text.replace(/%%|\/(?:\d+x\d+|orig)$/, (found) => (found === "%%" ? `${side}x${side}` : `/${side}x${side}`))}`);
  return url && /(?:^|[.-])avatars\./.test(url.hostname) ? url.href : "";
}
/** Pictures go through the site, as those of podcasts do. */
export function onlinePicture(uri: unknown, side = 400): string {
  const address = pictureAddress(uri, side);
  return address ? `/api/link-preview?image=${encodeURIComponent(address)}` : "";
}
export const coverOf = (track: OnlineTrack): string | undefined => [track.coverUri, track.albums?.[0]?.coverUri, track.ogImage, track.albums?.[0]?.ogImage].find((uri) => pictureAddress(uri, 400));
/** For the big player: the same picture, larger. */
export const bigPicture = (address: string) => (/image=https%3A%2F%2F(?:[\w.-]*-)?avatars\./.test(address) ? address.replace(/%2F400x400$/, "%2F1000x1000") : address);
export function onlineSong(track: OnlineTrack | null | undefined): OnlineSong | null {
  const id = String(track?.id ?? track?.realId ?? "").split(":")[0];
  const title = [clean(track?.title), clean(track?.version, 60)].filter(Boolean).join(" · ");
  if (!track || !isTrackId(id) || !title || track.available === false) return null;
  const artist = (track.artists ?? []).map((one) => clean(one.name, 80)).filter(Boolean).join(", ").slice(0, 180);
  const album = track.albums?.[0], art = onlinePicture(coverOf(track));
  return {
    src: `${ONLINE_SRC}${id}`, file: `${[artist, title].filter(Boolean).join(" - ").slice(0, 170)}.mp3`, title, artist, ...(art ? { art } : {}),
    ...(track.durationMs ? { seconds: Math.round(track.durationMs / 1000) } : {}), ...(clean(album?.title) ? { album: clean(album?.title) } : {}), ...(album?.year ? { year: album.year } : {}),
  };
}
export function onlineSongs(tracks: readonly (OnlineTrack | null | undefined)[] | null | undefined): OnlineSong[] {
  const seen = new Set<string>();
  return (tracks ?? []).flatMap((track) => { const song = onlineSong(track); if (!song || seen.has(song.src)) return []; seen.add(song.src); return [song]; });
}

export type Variant = { codec?: string; bitrateInKbps?: number; preview?: boolean };
/** The whole song before a piece of it, MP3 before the rest, then the better sound. */
export function bestVariant<T extends Variant>(rows: readonly T[]): T | null {
  const weight = (row: T) => (row.preview ? 0 : 10_000) + (row.codec === "mp3" ? 1_000 : 0) + Math.min(row.bitrateInKbps ?? 0, 320);
  return [...rows].sort((a, b) => weight(b) - weight(a))[0] ?? null;
}
/** A link of the answer is followed only to the servers of the service. */
export function onlineLink(value: string): URL | null {
  try { const url = new URL(value); return url.protocol === "https:" && !url.username && FILES.test(url.hostname) ? url : null; } catch { return null; }
}
/** The same song may already stand in the own music. */
export function withoutDoubles<T extends { title: string; artist: string }, S extends { title: string; artist: string }>(own: readonly T[], more: readonly S[]): S[] {
  const key = (row: { title: string; artist: string }) => `${row.title}|${row.artist.split(",")[0]}`.toLocaleLowerCase("ru").replace(/ё/g, "е").replace(/[^\p{L}\p{N}|]/gu, "");
  const have = new Set(own.map(key));
  return more.filter((row) => !have.has(key(row)));
}
