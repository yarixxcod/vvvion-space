export type PodcastFeed = { title: string; author: string; image: string; about: string; episodes: FeedEpisode[] };
export type FeedEpisode = { key: string; title: string; audio: string; seconds: number; notes: string; at: number };
export type Chapter = { at: number; title: string };
export type PodcastRow = { id: string; title: string; author: string; image: string; episodes: number; latest: string | null };
export type EpisodeRow = { id: string; podcastId: string; podcast: string; image: string; title: string; seconds: number; at: string; notes: string; chapters: Chapter[]; digest: string };
export type FoundPodcast = { feed: string; title: string; author: string; image: string };
export const MAX_SUBS = 100;
export const FEED_EPISODES = 200;

const ENTITY: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", mdash: "—", ndash: "–", laquo: "«", raquo: "»", hellip: "…" };
const decode = (text: string) => text.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (whole, name: string) => {
  if (name[0] !== "#") return ENTITY[name.toLowerCase()] ?? whole;
  const code = name[1]?.toLowerCase() === "x" ? parseInt(name.slice(2), 16) : Number(name.slice(1));
  return code > 31 && code < 0x110000 && !(code >= 0xd800 && code < 0xe000) ? String.fromCodePoint(code) : " ";
});

/** The inside of the first such tag, without the CDATA wrapper. */
function tag(xml: string, name: string): string {
  const found = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i").exec(xml)?.[1] ?? "";
  return /<!\[CDATA\[/.test(found) ? found.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1") : decode(found);
}
const attr = (open: string, name: string) => decode(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(open)?.slice(1).find(Boolean) ?? "");
const line = (text: string, size: number) => decode(text.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim().slice(0, size);

/** Notes keep their lines: the times of chapters are usually written there. */
export function plainNotes(html: string, size = 6_000): string {
  return decode(html.replace(/<(?:script|style)[\s\S]*?<\/(?:script|style)>/gi, " ").replace(/<(?:br|\/p|\/li|\/div|\/h\d)[^>]*>/gi, "\n").replace(/<li[^>]*>/gi, "• ").replace(/<[^>]*>/g, ""))
    .replace(/[^\S\n]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, size);
}

export function httpsUrl(value: string): string {
  try {
    const url = new URL(value.trim());
    if (url.protocol === "http:") url.protocol = "https:";
    return url.protocol === "https:" && !url.username && !url.password && url.href.length < 1_500 ? url.href : "";
  } catch { return ""; }
}

export function seconds(value: string): number {
  const parts = value.trim().split(":").map(Number);
  if (!parts.length || parts.length > 3 || parts.some((part) => !Number.isFinite(part) || part < 0)) return 0;
  return Math.min(360_000, Math.round(parts.reduce((sum, part) => sum * 60 + part, 0)));
}

export function parseFeed(xml: string): PodcastFeed | null {
  const start = xml.search(/<channel[\s>]/i);
  if (start < 0) return null;
  const channel = xml.slice(start);
  const first = channel.search(/<item[\s>]/i);
  const head = first < 0 ? channel : channel.slice(0, first);
  const title = line(tag(head, "title"), 160);
  if (!title) return null;
  const image = attr(/<itunes:image\s[^>]*>/i.exec(head)?.[0] ?? "", "href") || tag(/<image[\s>][\s\S]*?<\/image>/i.exec(head)?.[0] ?? "", "url");
  const episodes: FeedEpisode[] = [];
  for (const [item] of channel.matchAll(/<item[\s>][\s\S]*?<\/item>/gi)) {
    if (episodes.length >= FEED_EPISODES) break;
    const sound = [...item.matchAll(/<enclosure\s[^>]*>/gi)].map(([open]) => ({ url: httpsUrl(attr(open, "url")), type: attr(open, "type") })).find((row) => row.url && (!row.type || /^audio\//i.test(row.type)));
    const name = line(tag(item, "title"), 240);
    if (!sound || !name) continue;
    const at = Date.parse(line(tag(item, "pubDate"), 80));
    episodes.push({ key: line(tag(item, "guid"), 400) || sound.url, title: name, audio: sound.url, seconds: seconds(line(tag(item, "itunes:duration"), 20)),
      notes: plainNotes(tag(item, "content:encoded") || tag(item, "description") || tag(item, "itunes:summary")), at: Number.isFinite(at) ? Math.min(at, Date.now()) : Date.now() });
  }
  return { title, author: line(tag(head, "itunes:author"), 120), image: httpsUrl(image), about: plainNotes(tag(head, "description"), 600), episodes };
}

/** "12:30 About the topic" and "(01:02:03) – A topic", as authors write them in the notes. */
export function chaptersOf(notes: string, total = 0): Chapter[] {
  const out: Chapter[] = [];
  for (const raw of notes.split("\n")) {
    const found = /^[\s•*\-–—([]*((?:\d{1,2}:)?\d{1,2}:\d{2})[)\]]?\s*[-–—:.|]*\s*(\S.{1,180})$/.exec(raw);
    if (!found) continue;
    const at = seconds(found[1]!);
    if ((out.length && at <= out.at(-1)!.at) || (total && at >= total)) continue;
    out.push({ at, title: found[2]!.trim().slice(0, 140) });
  }
  return out.length >= 2 ? out.slice(0, 60) : [];
}
