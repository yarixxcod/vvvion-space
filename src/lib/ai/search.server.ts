import { tinyfishKey } from "@/lib/ai/tinyfish.server";
import { createSearchService, SearchFailure } from "@/lib/ai/search-service";
import { formatSearch, parseDuckHtml, sourceRow, type WebSource } from "@/lib/ai/search-rank";
import type { SearchEngine } from "@/lib/ai/search-engine";
export type { WebSource };
export { formatSearch };
export { searchQuery } from "@/lib/ai/search-rank";
const AGENT = "VVVionSpace/3.0 (web search)";

async function bodyText(response: Response): Promise<string> {
  if (!response.ok && response.status !== 202)
    throw new SearchFailure(response.status === 403 || response.status === 429 ? "blocked" : "error");
  const reader = response.body?.getReader();
  if (!reader) throw new SearchFailure("error");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > 900000) throw new SearchFailure("error");
      chunks.push(part.value);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}
function dateOf(value: unknown): string | undefined {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\d/.test(value)) return;
  const stamp = Date.parse(value);
  return Number.isFinite(stamp) ? new Date(stamp).toISOString() : undefined;
}
export function searchRegion(query: string): { language: "ru" | "en"; location?: "KZ" | "RU" } {
  const language = /[А-Яа-яЁёӘәҒғҚқҢңӨөҰұҮүҺһІі]/.test(query) ? "ru" : "en";
  if (/алмат|астан(?!ов)|казахстан|қазақстан|шымкент|караганд|қарағанд|актоб|ақтөбе|павлодар|усть-каменогорск|тенге|₸|almaty|astana|kazakhstan/i.test(query))
    return { language, location: "KZ" };
  if (/росси|москв|петербург|russia|moscow/i.test(query)) return { language, location: "RU" };
  return { language };
}
type SearchAdapter = (query: string, signal: AbortSignal) => Promise<WebSource[]>;

/** After a check for robots the engine stays closed for a while; asking again only loses time, so the next engine goes first. */
let duckRests = 0;
const DUCK_REST_MS = 3 * 60_000;

async function fetchDuck(query: string, signal: AbortSignal): Promise<WebSource[]> {
  if (duckRests > Date.now()) throw new SearchFailure("blocked");
  const region = searchRegion(query);
  const url = new URL("https://html.duckduckgo.com/html/");
  url.searchParams.set("q", query);
  url.searchParams.set("kl", region.location === "RU" ? "ru-ru" : "wt-wt");
  const response = await fetch(url, {
    headers: { accept: "text/html", "user-agent": AGENT },
    signal,
    redirect: "error",
  });
  const html = await bodyText(response);
  if (
    response.status === 202 ||
    /anomaly\.js|anomaly-modal|bots use DuckDuckGo|challenge-form/i.test(html)
  ) {
    duckRests = Date.now() + DUCK_REST_MS;
    throw new SearchFailure("blocked");
  }
  return parseDuckHtml(html);
}

async function fetchResults(url: URL, headers: Record<string, string>, signal: AbortSignal): Promise<WebSource[]> {
  const response = await fetch(url, { headers, signal, redirect: "error" });
  const json = JSON.parse(await bodyText(response));
  if (json.ok === false || !Array.isArray(json.results)) throw new SearchFailure("error");
  return json.results.flatMap((item: unknown) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    const hit = sourceRow(row.title, row.url, row.snippet);
    return hit ? [{ ...hit, publishedAt: dateOf(row.published_at ?? row.publishedAt ?? row.publicationdate) }] : [];
  });
}

const adapters = {
  duck: fetchDuck,
  tinyfish: async (query, signal) => {
    const key = tinyfishKey();
    if (!key) throw new SearchFailure("unavailable");
    const region = searchRegion(query);
    const url = new URL("https://api.search.tinyfish.ai");
    url.searchParams.set("query", query);
    url.searchParams.set("language", region.language);
    if (region.location) url.searchParams.set("location", region.location);
    return fetchResults(url, { accept: "application/json", "user-agent": AGENT, "x-api-key": key }, signal);
  },
  freeserp: async (query, signal) => {
    const url = new URL("https://freeserp.ai/api.php");
    url.searchParams.set("index", "web");
    url.searchParams.set("q", query);
    url.searchParams.set("size", "10");
    return fetchResults(url, { accept: "application/json", "user-agent": AGENT }, signal);
  },
} satisfies Record<SearchEngine, SearchAdapter>;

export const searchWeb = createSearchService((engine, query, signal) => adapters[engine](query, signal));
