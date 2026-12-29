import { publicFetch } from "@/lib/security/net-guard";
import { readArticle, type Article } from "./readable";

export type OpenArticle = Article & { url: string; site: string };
const AGENT = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const cache = new Map<string, { at: number; value: OpenArticle | null }>(), asked = new Map<string, number[]>();
const KEEP = 30 * 60_000;

/** A link of the aggregator hides the address of the paper: the aggregator itself is asked for it, the way its own page does. */
async function original(raw: string): Promise<string> {
  const url = new URL(raw), key = url.hostname === "news.google.com" ? /\/(?:articles|read)\/([\w-]{20,2000})/.exec(url.pathname)?.[1] : undefined;
  if (!key) return raw;
  const only = { allowHosts: ["news.google.com", "consent.google.com"], hops: 3 }, head = { "user-agent": AGENT, cookie: "CONSENT=YES+; SOCS=CAI" };
  const page = await publicFetch(`https://news.google.com/articles/${key}`, { headers: { ...head, accept: "text/html" }, signal: AbortSignal.timeout(9_000) }, only);
  const html = page.ok ? await page.text() : "", sign = /data-n-a-sg="([^"]+)"/.exec(html)?.[1], stamp = /data-n-a-ts="(\d+)"/.exec(html)?.[1];
  if (!sign || !stamp) return raw;
  const inner = JSON.stringify(["garturlreq", [["X", "X", ["X", "X"], null, null, 1, 1, "US:en", null, 1, null, null, null, null, null, 0, 1], "X", "X", 1, [1, 1, 1], 1, 1, null, 0, 0, null, 0], key, Number(stamp), sign]);
  const res = await publicFetch("https://news.google.com/_/DotsSplashUi/data/batchexecute", { method: "POST", headers: { ...head, "content-type": "application/x-www-form-urlencoded;charset=UTF-8" }, body: `f.req=${encodeURIComponent(JSON.stringify([[["Fbv4je", inner]]]))}`, signal: AbortSignal.timeout(9_000) }, only);
  const found = /garturlres\\",\\"(https?:[^"\\]+(?:\\\\u[0-9a-f]{4}[^"\\]*)*)/.exec(res.ok ? await res.text() : "")?.[1];
  return found ? found.replace(/\\+u([0-9a-f]{4})/gi, (_all, code: string) => String.fromCharCode(parseInt(code, 16))) : raw;
}
async function pageOf(raw: string): Promise<{ html: string; url: string }> {
  let now = raw.replace(/^http:/, "https:");
  for (let hop = 0; hop < 5; hop += 1) {
    const res = await publicFetch(now, { headers: { "user-agent": AGENT, accept: "text/html,application/xhtml+xml", "accept-language": "ru,kk;q=0.9,en;q=0.7" }, signal: AbortSignal.timeout(12_000) }, { hops: 0 });
    const next = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
    if (next) { await res.body?.cancel().catch(() => undefined); now = new URL(next, now).toString().replace(/^http:/, "https:"); continue; }
    if (!res.ok || !res.body || !/html/i.test(res.headers.get("content-type") ?? "")) { await res.body?.cancel().catch(() => undefined); throw new Error(`page ${res.status}`); }
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) { chunks.push(chunk); if ((size += chunk.length) > 5_000_000) break; }
    const bytes = Buffer.concat(chunks), name = /charset=["']?([\w-]+)/i.exec(res.headers.get("content-type") ?? "")?.[1] ?? /<meta[^>]+charset=["']?([\w-]+)/i.exec(bytes.subarray(0, 4_000).toString("latin1"))?.[1] ?? "utf-8";
    let decoder: TextDecoder;
    try { decoder = new TextDecoder(name); } catch { decoder = new TextDecoder(); }
    return { html: decoder.decode(bytes), url: now };
  }
  throw new Error("too many redirects");
}

/** Null: the page has no article to read, it opens as it is. */
export async function openArticle(userId: string, raw: unknown): Promise<{ article: OpenArticle | null; url: string }> {
  let url: string;
  try { const one = new URL(typeof raw === "string" ? raw.slice(0, 2_500) : ""); if (!/^https?:$/.test(one.protocol) || one.username || one.password) throw new Error(); url = one.toString(); } catch { throw new Error("Ссылка на новость не открылась"); }
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < KEEP) return { article: hit.value, url: hit.value?.url ?? url };
  const own = (asked.get(userId) ?? []).filter((at) => Date.now() - at < 3_600_000);
  if (own.length >= 200) throw new Error("Слишком много статей за час. Попробуйте позже");
  if (asked.size > 5_000) asked.clear();
  asked.set(userId, [...own, Date.now()]);
  let value: OpenArticle | null = null, real = url;
  try {
    real = await original(url).catch(() => url);
    if (new URL(real).hostname !== "news.google.com") {
      const page = await pageOf(real), article = readArticle(page.html, page.url);
      if (article) value = { ...article, url: page.url, site: new URL(page.url).hostname.replace(/^www\./, "") };
      real = page.url;
    }
  } catch (error) { console.error("[news] article:", new URL(real).hostname, error instanceof Error ? error.message : error); }
  if (cache.size >= 150) cache.delete(cache.keys().next().value!);
  if (value) cache.set(url, { at: Date.now(), value });
  return { article: value, url: real };
}
