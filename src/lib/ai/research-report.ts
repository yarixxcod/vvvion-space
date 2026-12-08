import type { SearchEngine } from "./search-engine.ts";
import type { SearchResult } from "./search-service.ts";
import type { Source } from "./types.ts";

type Search = (query: string, engine: SearchEngine, signal: AbortSignal) => Promise<SearchResult>;
type Open = (url: string, signal: AbortSignal) => Promise<{ text?: string; error?: string }>;
type Progress = (step: { id: string; tool: string; label: string; status: "running" | "done" | "error"; detail?: string }) => void;

export const PRICE_INTENT = /цен(?:а|ы|у|е|ам|ами|ник\p{L}*|\s)|стоимост|сколько\s+стоит|\bpric(?:e|es|ing)\b|\bcost\b|бағасы|бағаларын|қанша тұрады|₸/iu;

export function needsPublicEvidence(text: string) {
  return PRICE_INTENT.test(text) || /https?:\/\/|из\s+интернет[а-я]*|в\s+интернет[а-я]*|по\s+сайтам|(?:по|с)\s+источник\p{L}*|провер\p{L}*\s+(?:в\s+наличии|по\s+источникам)|можно\s+купить|прода[её]тся|в\s+наличии|актуальн\p{L}*\s+(?:данн|сведени|курс)|свеж\p{L}*\s+(?:новост|данн)|\b(?:in stock|online|current|latest|sources)\b|интернеттен/iu.test(text);
}

export async function searchWithFallback(search: Search, query: string, primary: SearchEngine, signal: AbortSignal, fallback: boolean) {
  const first = await search(query, primary, signal);
  if (!fallback || first.sources.length) return first;
  const attempts = [...first.summary.attempts];
  let elapsed = first.summary.durationMs;
  for (const engine of (["duck", "tinyfish", "freeserp"] as const)) {
    if (engine === primary) continue;
    signal.throwIfAborted();
    const next = await search(query, engine, signal);
    attempts.push(...next.summary.attempts);
    elapsed += next.summary.durationMs;
    if (next.sources.length) return {
      sources: next.sources,
      summary: { ...next.summary, requested: primary, attempts, durationMs: elapsed },
    };
  }
  return { sources: [], summary: { ...first.summary, attempts, durationMs: elapsed,
    status: attempts.some(item => item.status === "empty") ? "empty" as const : "unavailable" as const } };
}

function httpsUrl(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password &&
        ![...url.searchParams.keys()].some(key => /(?:^|[_-])(?:token|secret|password|auth|api[_-]?key|signature)(?:$|[_-])/iu.test(key))) return url;
  } catch { /* Invalid addresses are skipped. */ }
}

const priceToken = /(?:\d[\d\s.,]{0,20}\s*(?:₸|тенге|тг(?:\.|(?=$|[^\p{L}]))|KZT|руб(?:\.|лей)?|₽|€|USD|EUR)|(?:₸|\$|€|£)\s*\d[\d\s.,]{0,20})/giu;

function excerpts(text: string, prices: boolean) {
  const clean = text.replace(/\s+/gu, " ").trim();
  if (!prices) return clean.length >= 100 ? [clean.slice(0, 650)] : [];
  const found: string[] = [];
  let after = -1;
  for (const m of clean.matchAll(priceToken)) {
    const start = m.index ?? 0;
    if (start < after) continue;
    after = Math.min(clean.length, start + m[0].length + 85);
    found.push(clean.slice(Math.max(0, start - 105), after).trim());
    if (found.length === 8) break;
  }
  return found;
}

function markdownText(value: string) {
  return value.replace(/[\\`*_[\]<>|~!&]/gu, "\\$&");
}

export async function collectResearchReport({
  query, refinedQuery, engine, fallback, priceTask, url, search, open, signal, progress,
}: {
  query: string; refinedQuery?: string; engine: SearchEngine; fallback: boolean; priceTask: boolean; url?: string;
  search: Search; open: Open; signal: AbortSignal; progress: Progress;
}) {
  const budget = AbortSignal.any([signal, AbortSignal.timeout(48_000)]);
  const pages = new Map<string, { source: Source; excerpts: string[] }>();
  const seen = new Set<string>();
  const checkedHosts = new Set<string>();
  const summaries: SearchResult["summary"][] = [];
  const requested = url && httpsUrl(url);
  let pageCount = 0;
  const alternate = priceTask ? `${query} каталог цены` : `${query} источник`;
  const queries = [...new Set([refinedQuery || query, refinedQuery ? query : alternate])];
  try {
    for (const ask of queries) {
      budget.throwIfAborted();
      const id = `research-search-${summaries.length}`;
      const step = { id, tool: "web_search", label: "Ищу источники" };
      progress({ ...step, status: "running" });
      let result: SearchResult;
      try {
        result = await searchWithFallback(search, ask, engine, budget, fallback);
      } catch {
        progress({ ...step, status: "error" });
        budget.throwIfAborted();
        continue;
      }
      summaries.push(result.summary);
      progress({ ...step, status: result.sources.length ? "done" : "error" });
      const candidates = [
        ...(requested ? [{ title: requested.hostname, url: requested.href, snippet: "" }] : []),
        ...result.sources,
      ].flatMap(source => {
        const address = httpsUrl(source.url);
        if (!address) return [];
        address.hash = "";
        return [{ source: { ...source, url: address.href }, address }];
      });
      // Try a different site before spending the budget on more pages of the same host.
      const diverse = new Map<string, (typeof candidates)[number]>();
      for (const item of candidates) {
        if (!seen.has(item.address.href) && !diverse.has(item.address.hostname)) diverse.set(item.address.hostname, item);
      }
      const preferred = [...diverse.values()].sort((a, b) => Number(checkedHosts.has(a.address.hostname)) - Number(checkedHosts.has(b.address.hostname)));
      for (const { source, address } of [...preferred, ...candidates]) {
        budget.throwIfAborted();
        if (pageCount >= 7 || pages.size >= 4) break;
        if (seen.has(address.href)) continue;
        seen.add(address.href);
        checkedHosts.add(address.hostname);
        const reading = { id: `research-page-${pageCount++}`, tool: "fetch_url", label: "Проверяю страницу", detail: address.hostname };
        progress({ ...reading, status: "running" });
        const page = await open(address.href, budget).catch(() => ({} as { text?: string }));
        const quotes = excerpts(page.text || "", priceTask);
        if (quotes.length) pages.set(address.href, { source: { ...source, snippet: quotes[0] }, excerpts: quotes });
        progress({ ...reading, status: quotes.length ? "done" : "error" });
      }
      if (pages.size >= 2 || pageCount >= 7) break;
    }
  } catch (error) {
    signal.throwIfAborted();
    if (!budget.aborted) throw error;
  }
  const sources = [...pages.values()].map(item => item.source);
  const successful = summaries.filter(item => item.status === "found");
  const latest = successful.at(-1) ?? summaries.at(-1);
  const summary = latest && { ...latest, used: [...new Set(successful.flatMap(item => item.used))],
    attempts: summaries.flatMap(item => item.attempts).slice(0, 4), durationMs: summaries.reduce((ms, item) => ms + item.durationMs, 0) };
  const sections = [...pages.values()].map(({ source, excerpts: quotes }) =>
    `## ${markdownText(source.title.replace(/\s+/gu, " ").slice(0, 170))}\n\n[Источник](<${source.url}>)\n\n${quotes.map(quote => "> " + markdownText(quote)).join("\n\n")}`,
  );
  return {
    sources,
    summary,
    markdown: sections.length ? [
      "# Результаты проверки",
      `Запрос: ${markdownText(query)}`,
      `Проверено: ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC.`,
      priceTask
        ? "Ниже приведены фрагменты страниц с ценами. Результат частичный. Наличие и итоговая цена могут измениться."
        : "Ниже приведены отрывки прочитанных страниц. Результат ограничен доступными источниками.",
      ...sections,
    ].join("\n\n") : "",
  };
}
