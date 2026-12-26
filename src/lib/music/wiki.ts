/** Finds a musician in Wikipedia by a name from the tags of a file. Pure except for `ask`, so it can be tested without a network. */
export type ArtistFacts = { title: string; about: string; url: string; image: string; genres: string[] };
type Ask = (url: string) => Promise<unknown>;
type Page = { title?: string; extract?: string; fullurl?: string; missing?: unknown; thumbnail?: { source?: string }; pageprops?: { wikibase_item?: string; disambiguation?: string } };
type Entity = { claims?: Record<string, { mainsnak?: { datavalue?: { value?: { id?: string } | string } } }[]>; labels?: Record<string, { value?: string }> };

const SUFFIX = { ru: ["", " (группа)", " (певица)", " (певец)", " (музыкант)", " (рэпер)", " (музыкальный коллектив)"], en: ["", " (band)", " (musician)", " (singer)", " (rapper)", " (group)", " (DJ)"] } as const;
/** MusicBrainz artist, Spotify artist, record label, genre: only a musician has them. */
const MUSIC = ["P434", "P1902", "P264", "P136"];

export const artistKey = (name: string) => name.normalize("NFKC").toLocaleLowerCase("ru").replace(/ё/g, "е").replace(/[^\p{L}\p{N}]+/gu, " ").trim().slice(0, 120);

const api = (host: string, params: Record<string, string>) => `https://${host}/w/api.php?${new URLSearchParams({ format: "json", formatversion: "2", ...params })}`;
const FIELDS = { prop: "extracts|pageprops|pageimages|info", exintro: "1", explaintext: "1", exlimit: "max", piprop: "thumbnail", pithumbsize: "480", inprop: "url", redirects: "1" };
const pagesOf = (body: unknown): Page[] => { const rows = (body as { query?: { pages?: unknown } } | null)?.query?.pages; return Array.isArray(rows) ? (rows as Page[]) : []; };

function picture(value: string | undefined): string {
  try { const url = new URL(value ?? ""); return url.protocol === "https:" && url.hostname === "upload.wikimedia.org" ? url.href : ""; } catch { return ""; }
}
const short = (text: string) => {
  const clean = text.replace(/\s*\([^()]*(?:англ\.|род\.|born|наст\.)[^()]*\)/g, "").replace(/\s+/g, " ").trim();
  if (clean.length <= 700) return clean;
  const cut = clean.slice(0, 700);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "));
  return end > 250 ? cut.slice(0, end + 1) : `${cut.trimEnd()}…`;
};

async function musicians(pages: Page[], ask: Ask, lang: string): Promise<{ page: Page; genres: string[] } | null> {
  const good = pages.filter((page) => page.missing === undefined && (page.extract?.length ?? 0) > 30 && page.pageprops?.disambiguation === undefined && /^Q\d+$/.test(page.pageprops?.wikibase_item ?? ""));
  if (!good.length) return null;
  const body = await ask(api("www.wikidata.org", { action: "wbgetentities", ids: good.slice(0, 12).map((page) => page.pageprops!.wikibase_item!).join("|"), props: "claims" }));
  const entities = (body as { entities?: Record<string, Entity> } | null)?.entities ?? {};
  for (const page of good) {
    const claims = entities[page.pageprops!.wikibase_item!]?.claims ?? {};
    // A film or a book has a genre too: then one of the marks of a musician must stand beside it.
    if (!MUSIC.slice(0, 3).some((id) => claims[id]?.length) && !(claims.P136?.length && /музык|групп|пев(?:ец|ица)|рэпер|композитор|диджей|band|singer|musician|rapper|composer|DJ\b/i.test(page.extract!.slice(0, 400)))) continue;
    const ids = (claims.P136 ?? []).flatMap((claim) => { const value = claim.mainsnak?.datavalue?.value; return value && typeof value === "object" && /^Q\d+$/.test(value.id ?? "") ? [value.id!] : []; }).slice(0, 5);
    if (!ids.length) return { page, genres: [] };
    const named = (await ask(api("www.wikidata.org", { action: "wbgetentities", ids: ids.join("|"), props: "labels", languages: `${lang}|ru|en` }))) as { entities?: Record<string, Entity> } | null;
    return { page, genres: ids.flatMap((id) => { const labels = named?.entities?.[id]?.labels; const label = labels?.[lang]?.value ?? labels?.ru?.value ?? labels?.en?.value; return label ? [label.slice(0, 40)] : []; }) };
  }
  return null;
}

/** Null: there is no such musician. Throws when Wikipedia itself did not answer, so that nobody is written down as missing. */
export async function findArtist(name: string, ask: Ask): Promise<ArtistFacts | null> {
  const clean = name.replace(/[|#<>[\]{}_]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
  if (clean.length < 2) return null;
  const key = artistKey(clean);
  for (const lang of ["ru", "en"] as const) {
    const host = `${lang}.wikipedia.org`;
    const order = SUFFIX[lang].map((tail) => clean + tail);
    const exact = pagesOf(await ask(api(host, { action: "query", titles: order.join("|"), ...FIELDS })));
    let found = await musicians(exact, ask, lang);
    if (!found) {
      const near = pagesOf(await ask(api(host, { action: "query", generator: "search", gsrsearch: `${clean} ${lang === "ru" ? "музыкант группа" : "musician band"}`, gsrlimit: "5", gsrnamespace: "0", ...FIELDS })));
      found = await musicians(near.filter((page) => { const title = artistKey((page.title ?? "").replace(/\([^)]*\)/g, "")); return title === key || title.split(" ").sort().join(" ") === key.split(" ").sort().join(" "); }), ask, lang);
    }
    if (found) {
      const { page, genres } = found;
      return { title: (page.title ?? clean).replace(/\s*\([^)]*\)$/, "").slice(0, 120), about: short(page.extract ?? ""), url: page.fullurl?.startsWith(`https://${host}/`) ? page.fullurl : "", image: picture(page.thumbnail?.source), genres };
    }
  }
  return null;
}

export async function askWiki(url: string): Promise<unknown> {
  const res = await fetch(url, { headers: { accept: "application/json", "user-agent": "VVVionSpace/1.0 (https://vvvion.space; music cards)" }, signal: AbortSignal.timeout(7_000) });
  if (!res.ok) { await res.body?.cancel().catch(() => undefined); throw new Error("Википедия не ответила"); }
  return res.json();
}
