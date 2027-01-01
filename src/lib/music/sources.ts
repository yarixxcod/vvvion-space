/**
 * Who a musician is, from several places at once: Deezer has faces and listeners for almost everyone, TheAudioDB a biography,
 * Wikipedia the best description in Russian; about small ones Wikidata, MusicBrainz and Discogs know something. None of them needs a key and none of them alone decides whether the card exists.
 * Pure except for `ask`, so it is tested without a network.
 */
import { artistKey, askWiki, findArtist, findEntity, type ArtistFacts } from "./wiki.ts";

type Ask = (url: string) => Promise<unknown>;
export type ArtistFace = { title: string; image: string; url: string; fans: number; albums: number; id: string };
export type ArtistStory = { about: string; genres: string[]; image: string };
export type Release = { title: string; year: number };
/** What is known for certain even when nobody has written a story. */
export type ArtistOrigin = { /** Two letters. */ country?: string; group?: boolean; /** Founded or born. */ since?: number; first?: number; last?: Release };
export type ArtistAll = ArtistFacts & { fans: number; albums: number; releases: Release[]; origin: ArtistOrigin; spare: string[]; /** Some place was silent: worth asking again soon. */ partial: boolean };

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
  const image = rows.map((row) => photoOf(row.picture_xl) || photoOf(row.picture_big)).find(Boolean) ?? "";
  const url = text(best.link, 200);
  return { title: text(best.name, 120), image, url: /^https:\/\/www\.deezer\.com\/artist\/\d+$/.test(url) ? url : "", fans: count(best.nb_fan), albums: count(best.nb_album), id: /\/artist\/(\d+)$/.exec(url)?.[1] ?? "" };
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

/** Albums and singles with their years, the newest first. */
export async function findReleases(id: string, ask: Ask): Promise<Release[]> {
  const body = (await ask(`https://api.deezer.com/artist/${id}/albums?limit=100`)) as { data?: unknown } | null;
  if (!Array.isArray(body?.data)) throw new Error("Deezer did not answer");
  return (body.data as Record<string, unknown>[]).flatMap((row) => {
    const year = Number(/^(\d{4})-/.exec(text(row?.release_date, 10))?.[1]), title = text(row?.title, 120);
    return title && year > 1900 && year < 2100 ? [{ title, year, day: text(row.release_date, 10) }] : [];
  }).sort((a, b) => (a.day < b.day ? 1 : -1)).slice(0, 100).map(({ title, year }) => ({ title, year }));
}

const yearOf = (value: unknown) => { const year = Number(/^(\d{4})/.exec(text(value, 10))?.[1]); return year > 1800 && year < 2100 ? year : undefined; };
/** MusicBrainz knows where a musician comes from, and where Discogs tells about them. */
export async function findRoots(name: string, ask: Ask): Promise<{ about: string; url: string; origin: ArtistOrigin; genres: string[] } | null> {
  const key = artistKey(name);
  const query = name.replace(/["\\]/g, " ").slice(0, 80);
  const body = (await ask(`https://musicbrainz.org/ws/2/artist?${new URLSearchParams({ query: `artist:"${query}" OR alias:"${query}"`, fmt: "json", limit: "10" })}`)) as { artists?: unknown } | null;
  if (!Array.isArray(body?.artists)) throw new Error("MusicBrainz did not answer");
  const rows = (body.artists as Record<string, unknown>[]).filter((row) => [row?.name, ...(Array.isArray(row?.aliases) ? (row.aliases as { name?: unknown }[]).map((item) => item?.name) : [])].some((item) => artistKey(text(item, 120)) === key));
  // Two with one name: nobody can say which of them sings here.
  if (rows.length !== 1 || !/^[0-9a-f-]{36}$/.test(text(rows[0]!.id, 36))) return null;
  const row = rows[0]!;
  const span = (row["life-span"] ?? {}) as { begin?: unknown };
  const country = text(row.country, 2);
  const origin: ArtistOrigin = { ...(/^[A-Z]{2}$/.test(country) && !/^X/.test(country) ? { country } : {}), group: row.type !== "Person", ...(yearOf(span.begin) ? { since: yearOf(span.begin)! } : {}) };
  const genres = (Array.isArray(row.tags) ? (row.tags as { name?: unknown; count?: unknown }[]) : []).filter((tag) => count(tag.count) > 0).sort((a, b) => count(b.count) - count(a.count)).map((tag) => text(tag.name, 40)).filter(Boolean).slice(0, 3);
  const more = (await ask(`https://musicbrainz.org/ws/2/artist/${text(row.id, 36)}?inc=url-rels&fmt=json`).catch(() => null)) as { relations?: { type?: unknown; url?: { resource?: unknown } }[] } | null;
  const page = (more?.relations ?? []).map((item) => /^https:\/\/www\.discogs\.com\/artist\/(\d+)$/.exec(text(item?.url?.resource, 200))).find(Boolean);
  const told = page ? ((await ask(`https://api.discogs.com/artists/${page[1]}`).catch(() => null)) as { profile?: unknown } | null) : null;
  return { about: brief(unmarked(text(told?.profile, 6_000))), url: page?.[0] ?? "", origin, genres };
}
/** Discogs writes links as [a=Name], [l123], [url=…]word[/url]. */
const unmarked = (value: string) => value.replace(/\[(?:a|l|m|r)=([^\]]+)\]/gi, "$1").replace(/\[url=[^\]]*\]([\s\S]*?)\[\/url\]/gi, "$1").replace(/\[\/?[a-z]+\d*(?:=[^\]]*)?\]/gi, "").replace(/ {2,}/g, " ").trim();

const WORDS = {
  ru: { country: "Страна", group: "Год основания", born: "Год рождения", first: "Первый релиз", last: "Последний релиз" },
  en: { country: "Country", group: "Founded", born: "Born", first: "First release", last: "Latest release" },
  kk: { country: "Елі", group: "Құрылған жылы", born: "Туған жылы", first: "Алғашқы релиз", last: "Соңғы релиз" },
} as const;
/** Only what the catalogues say, no story around it. */
export function plainStory(origin: ArtistOrigin, lang: "ru" | "en" | "kk" = "ru"): string {
  const w = WORDS[lang];
  let country = "";
  try { country = origin.country ? new Intl.DisplayNames([lang], { type: "region" }).of(origin.country) ?? "" : ""; } catch { /* an unknown code */ }
  return [
    country ? `${w.country}: ${country}.` : "", origin.since ? `${origin.group === false ? w.born : w.group}: ${origin.since}.` : "",
    origin.first && origin.first !== origin.last?.year ? `${w.first}: ${origin.first}.` : "", origin.last ? `${w.last}: «${origin.last.title}», ${origin.last.year}.` : "",
  ].filter(Boolean).join(" ");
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
  const value = <T,>(item: PromiseSettledResult<T>) => (item.status === "fulfilled" ? item.value : null);
  const [wiki, face] = await Promise.allSettled([findArtist(name, ask.wiki), findFace(name, ask.other)]);
  const w = value(wiki), f = value(face);
  // TheAudioDB allows only thirty questions a minute, so it is asked only for what the others do not know.
  const need = !w?.about || !(w.image || f?.image);
  const [story, list] = await Promise.allSettled([need ? findStory(name, ask.other) : null, f?.id ? findReleases(f.id, ask.other) : null]);
  const s = value(story), releases = value(list) ?? [];
  const silent = !w?.about && !s?.about;
  const [entity, roots] = await Promise.allSettled([silent && wiki.status === "fulfilled" ? findEntity(name, ask.wiki) : null, silent ? findRoots(name, ask.other) : null]);
  const e = value(entity), m = value(roots);
  if (wiki.status === "rejected" && face.status === "rejected" && story.status === "rejected") throw new Error("Справочники не ответили");
  if (!w && !f && !s && !e && !m) return null;
  const images = [f?.image, w?.image, e?.image, s?.image].filter((item): item is string => Boolean(item));
  const genres = [w?.genres, e?.genres, s?.genres, m?.genres].find((item) => item?.length) ?? [];
  const last = releases[0], first = releases.at(-1);
  const about = w?.about || s?.about || (e?.about && e.about.length > 80 ? e.about : "") || m?.about || e?.about || "";
  const url = w?.url || (about && about === e?.about ? e.url : "") || (about && about === m?.about ? m.url : "") || f?.url || "";
  return {
    title: w?.title || f?.title || e?.title || name.slice(0, 120), about, url, image: images[0] ?? "", spare: images.slice(1), genres, fans: f?.fans ?? 0, albums: f?.albums ?? 0,
    agent: w?.agent ?? e?.agent ?? (wiki.status === "fulfilled" ? false : null), releases, origin: { ...m?.origin, ...(first ? { first: first.year } : {}), ...(last ? { last } : {}) },
    partial: [wiki, face, story, list, entity, roots].some((item) => item.status === "rejected"),
  };
}

async function askOther(url: string): Promise<unknown> {
  const res = await fetch(url, { headers: { accept: "application/json", "user-agent": "Mozilla/5.0 (compatible; VVVionSpace/1.2; +https://vvvion.space)" }, signal: AbortSignal.timeout(7_000) });
  if (!res.ok) { await res.body?.cancel().catch(() => undefined); console.warn("[music]", new URL(url).hostname, res.status); throw new Error("Справочник не ответил"); }
  return res.json();
}
export const askEverywhere = { wiki: askWiki, other: askOther };
