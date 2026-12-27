/**
 * Who a musician is, from several places at once: Deezer has faces and listeners for almost everyone, TheAudioDB a biography,
 * Wikipedia the best description in Russian. None of them needs a key and none of them alone decides whether the card exists.
 * Pure except for `ask`, so it is tested without a network.
 */
import { artistKey, askWiki, findArtist, type ArtistFacts } from "./wiki.ts";

type Ask = (url: string) => Promise<unknown>;
export type ArtistFace = { title: string; image: string; url: string; fans: number; albums: number };
export type ArtistStory = { about: string; genres: string[]; image: string };
export type ArtistAll = ArtistFacts & { fans: number; albums: number; spare: string[]; /** Some place was silent: worth asking again soon. */ partial: boolean };

/** Where photos may be taken from; nothing else is ever opened by the server for a card. */
export const PHOTO_HOSTS = ["upload.wikimedia.org", "commons.wikimedia.org", "cdn-images.dzcdn.net", "e-cdns-images.dzcdn.net", "cdns-images.dzcdn.net", "e-cdn-images.dzcdn.net", "api.deezer.com", "www.theaudiodb.com", "theaudiodb.com", "r2.theaudiodb.com"];

const text = (value: unknown, size: number) => (typeof value === "string" ? value.replace(/\0/g, "").replace(/\r\n?/g, "\n").trim().slice(0, size) : "");
const count = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.min(2_000_000_000, Math.floor(value)) : 0);
/** The same words in any order: "Земфира Рамазанова" and "Рамазанова Земфира". */
const same = (a: string, b: string) => a === b || a.split(" ").sort().join(" ") === b.split(" ").sort().join(" ");

function photoOf(value: unknown): string {
  try {
    const url = new URL(typeof value === "string" ? value : "");
    // An address without the hash of a picture is the grey silhouette of Deezer.
    return url.protocol === "https:" && PHOTO_HOSTS.includes(url.hostname) && !/\/images\/artist\/\//.test(url.pathname) ? url.href : "";
  } catch { return ""; }
}

/** Namesakes are common there: the one with the most listeners is meant. */
export async function findFace(name: string, ask: Ask): Promise<ArtistFace | null> {
  const key = artistKey(name);
  if (!key) return null;
  const body = (await ask(`https://api.deezer.com/search/artist?${new URLSearchParams({ q: name.slice(0, 80), limit: "15" })}`)) as { data?: unknown; error?: unknown } | null;
  if (!Array.isArray(body?.data)) throw new Error("Deezer did not answer");
  const rows = (body.data as Record<string, unknown>[]).filter((row) => same(artistKey(text(row?.name, 120)), key)).sort((a, b) => count(b.nb_fan) - count(a.nb_fan));
  const best = rows[0];
  if (!best) return null;
  const image = rows.map((row) => photoOf(row.picture_big) || photoOf(row.picture_xl)).find(Boolean) ?? "";
  const url = text(best.link, 200);
  return { title: text(best.name, 120), image, url: /^https:\/\/www\.deezer\.com\/artist\/\d+$/.test(url) ? url : "", fans: count(best.nb_fan), albums: count(best.nb_album) };
}

export async function findStory(name: string, ask: Ask): Promise<ArtistStory | null> {
  const key = artistKey(name);
  if (!key) return null;
  const body = (await ask(`https://www.theaudiodb.com/api/v1/json/123/search.php?${new URLSearchParams({ s: name.slice(0, 80) })}`)) as { artists?: unknown } | null;
  if (!body || typeof body !== "object") throw new Error("TheAudioDB did not answer");
  const row = (Array.isArray(body.artists) ? (body.artists as Record<string, unknown>[]) : []).find((item) => same(artistKey(text(item?.strArtist, 120)), key));
  if (!row) return null;
  return { about: brief(text(row.strBiographyRU, 6_000) || text(row.strBiographyEN, 6_000)), genres: [text(row.strGenre, 40), text(row.strStyle, 40)].filter((item, at, all) => item && all.indexOf(item) === at), image: photoOf(row.strArtistThumb) || photoOf(row.strArtistFanart) };
}

/** Whole sentences up to a size that is still read on a phone. */
export function brief(value: string, size = 900): string {
  const clean = value.replace(/\s+/g, " ").trim();
  if (clean.length <= size) return clean;
  const cut = clean.slice(0, size);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
  return end > size / 3 ? cut.slice(0, end + 1) : `${cut.trimEnd()}…`;
}

/** Null: nobody knows such a musician. Throws only when no place answered at all. */
export async function gatherArtist(name: string, ask: { wiki: Ask; other: Ask }): Promise<ArtistAll | null> {
  const [wiki, face] = await Promise.allSettled([findArtist(name, ask.wiki), findFace(name, ask.other)]);
  // TheAudioDB allows only thirty questions a minute, so it is asked only for what the others do not know.
  const need = wiki.status === "rejected" || !wiki.value?.about || !(wiki.value.image || (face.status === "fulfilled" && face.value?.image));
  const [story] = await Promise.allSettled([need ? findStory(name, ask.other) : Promise.resolve(null)]);
  if (wiki.status === "rejected" && face.status === "rejected" && story.status === "rejected") throw new Error("Справочники не ответили");
  const w = wiki.status === "fulfilled" ? wiki.value : null, f = face.status === "fulfilled" ? face.value : null, s = story.status === "fulfilled" ? story.value : null;
  if (!w && !f && !s) return null;
  const images = [f?.image, w?.image, s?.image].filter((item): item is string => Boolean(item));
  return {
    title: w?.title || f?.title || name.slice(0, 120), about: w?.about || s?.about || "", url: w?.url || f?.url || "", image: images[0] ?? "", spare: images.slice(1),
    genres: w?.genres.length ? w.genres : s?.genres ?? [], fans: f?.fans ?? 0, albums: f?.albums ?? 0,
    partial: [wiki, face, story].some((item) => item.status === "rejected"),
  };
}

async function askOther(url: string): Promise<unknown> {
  const res = await fetch(url, { headers: { accept: "application/json", "user-agent": "Mozilla/5.0 (compatible; VVVionSpace/1.2; +https://vvvion.space)" }, signal: AbortSignal.timeout(7_000) });
  if (!res.ok) { await res.body?.cancel().catch(() => undefined); console.warn("[music]", new URL(url).hostname, res.status); throw new Error("Справочник не ответил"); }
  return res.json();
}
export const askEverywhere = { wiki: askWiki, other: askOther };
