import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { assertActive } from "@/lib/social/access";
import {
  cleanCountries,
  cleanQuery,
  cleanTopic,
  TOPIC_WORDS,
  parseNews,
  parseRss,
  type NewsCode,
  type NewsItem,
  type NewsTopic,
} from "@/lib/news/parse";

const TTL = 5 * 60 * 1000;

const cache = new Map<string, { at: number; items: NewsItem[] }>();

const NAME: Record<NewsCode, string> = { KZ: "Казахстан", RU: "Россия", UZ: "Узбекистан", KG: "Кыргызстан", BY: "Беларусь" };

// Publishers give pictures and a short text, which the aggregator does not.
const PUBLISHERS: Record<NewsCode, { url: string; name: string }[]> = {
  KZ: [{ url: "https://tengrinews.kz/news.rss", name: "Tengrinews" }],
  RU: [{ url: "https://lenta.ru/rss/news", name: "Lenta.ru" }, { url: "https://www.interfax.ru/rss.asp", name: "Интерфакс" }],
  UZ: [{ url: "https://www.gazeta.uz/ru/rss/", name: "Газета.uz" }],
  KG: [{ url: "https://24.kg/rss/", name: "24.kg" }],
  BY: [{ url: "https://www.belta.by/rss", name: "БелТА" }],
};
const FRESH = 36 * 60 * 60 * 1000;
async function feed(url: string, country: NewsCode, name = ""): Promise<NewsItem[]> {
  try {
    const response = await fetch(url, { headers: { accept: "application/rss+xml, application/xml, text/xml", "user-agent": name ? "vvvion.space" : "Mozilla/5.0" }, signal: AbortSignal.timeout(8_000) });
    if (!response.ok) { await response.body?.cancel(); return []; }
    const bytes = await response.arrayBuffer(), charset = /encoding=["']([\w-]+)["']/i.exec(new TextDecoder("latin1").decode(bytes.slice(0, 200)))?.[1] ?? "utf-8";
    const xml = new TextDecoder(/^(?:windows-1251|koi8-r)$/i.test(charset) ? charset : "utf-8").decode(bytes);
    return xml.length <= 3_000_000 && xml.includes("<item") ? parseRss(xml, country, name) : [];
  } catch { return []; }
}
const publisherNews = async (country: NewsCode) => (await Promise.all(PUBLISHERS[country].map((item) => feed(item.url, country, item.name))))
  .flatMap((rows) => rows.filter((item) => item.publishedAt && Date.parse(item.publishedAt) > Date.now() - FRESH).slice(0, 8));
const google = (country: NewsCode, words: string, days: number) => feed(`https://news.google.com/rss/search?q=${encodeURIComponent(`${words} when:${days}d`)}&hl=ru&gl=${country}&ceid=${country}:ru`, country);

async function fetchFreeNews(countries: NewsCode[], token: string): Promise<NewsItem[]> {
  const url = `https://freenewsapi.ai/v1/search?country=${countries.join(",")}&lang=ru&date=today&size=20`;
  const response = await fetch(url, {
    headers: {
      accept: "application/json",
      authorization: `Bearer ${token}`,
      "user-agent": "vvvion.space",
    },
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error("Новости сейчас не отвечают");
  const text = await response.text();
  if (text.length > 1_500_000 || text.trim().startsWith("<"))
    throw new Error("Новости сейчас не отвечают");
  return parseNews(JSON.parse(text) as unknown);
}

/** The newest first; the same story from two places is shown once, the one with a picture wins. */
function mergeNews(all: NewsItem[], most: number): NewsItem[] {
  const at = new Map<string, NewsItem>();
  for (const item of all) {
    const key = item.title.toLocaleLowerCase("ru").replace(/[^\p{L}\p{N}]+/gu, " ").trim().slice(0, 80);
    const known = at.get(key);
    if (!known || (!known.image && item.image)) at.set(key, item);
  }
  return [...at.values()].sort((a, b) => (Date.parse(b.publishedAt) || 0) - (Date.parse(a.publishedAt) || 0)).slice(0, most);
}
async function fetchOpen(countries: NewsCode[], topic: NewsTopic, query: string): Promise<NewsItem[]> {
  if (query) return mergeNews(await google(countries[0]!, query, 7), 40);
  const found = await Promise.all(countries.map(async (country) => topic === "main"
    ? [...(await google(country, NAME[country], 1)).slice(0, 10), ...(await publisherNews(country))]
    : (await google(country, `${NAME[country]} ${TOPIC_WORDS[topic]}`, 2)).slice(0, 14)));
  return mergeNews(found.flat(), 40);
}

export async function fetchNews(countries: NewsCode[], topic: NewsTopic = "main", query = ""): Promise<NewsItem[]> {
  const key = `${query ? countries[0] : countries.join(",")}|${query ? "" : topic}|${query.toLocaleLowerCase("ru")}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.items;
  const token = (process.env.FREENEWS_API_KEY || "").trim();
  let items: NewsItem[] = [];
  if (token && topic === "main" && !query) {
    try {
      items = await fetchFreeNews(countries, token);
    } catch {
      items = [];
    }
  }
  if (!items.length) {
    try {
      items = await fetchOpen(countries, topic, query);
    } catch {
      if (hit) return hit.items;
      throw new Error("Новости сейчас не отвечают");
    }
  }
  if (!items.length) {
    if (hit) return hit.items;
    if (query || topic !== "main") return [];
    throw new Error("Новости сейчас не отвечают");
  }
  // Searches are many: the oldest answers leave first.
  if (cache.size >= 200) cache.delete(cache.keys().next().value!);
  cache.set(key, { at: Date.now(), items });
  return items;
}

export const loadNews = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const raw = input && typeof input === "object" ? (input as { countries?: unknown; topic?: unknown; query?: unknown }) : { countries: input };
    const countries = cleanCountries(raw.countries);
    if (!countries.length) throw new Error("Выберите страну");
    return { countries, topic: cleanTopic(raw.topic), query: cleanQuery(raw.query) };
  })
  .handler(async ({ context, data }): Promise<NewsItem[]> => {
    await assertActive(context.userId);
    return fetchNews(data.countries, data.topic, data.query);
  });

/** The full text of a story, to read it here and not on the page of the paper. */
export const loadArticle = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => ({ url: typeof (input as { url?: unknown } | null)?.url === "string" ? (input as { url: string }).url.slice(0, 2_500) : "" }))
  .handler(async ({ context, data }) => {
    await assertActive(context.userId);
    return (await import("@/lib/news/article.server")).openArticle(context.userId, data.url);
  });
