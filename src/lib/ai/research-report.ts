import type { SearchEngine } from "./search-engine.ts";
import type { SearchResult } from "./search-service.ts";
import type { Source } from "./types.ts";
import { queryTokens, searchQuery, sourceSite } from "./search-rank.ts";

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
  // In the order of quality: DuckDuckGo closes itself after a few questions in a row, FreeSERP is slow and mixes in other cities.
  for (const engine of (["tinyfish", "duck", "freeserp"] as const)) {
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

// Query terms describe the subject, not the instruction to create a document or
// generic words like "best". Reuse the search normalizer but verify fetched text.
const researchStop = /^(?:хоч\p{L}*|пожалуйст\p{L}*|поищ\p{L}*|найд\p{L}*|подбер\p{L}*|провер\p{L}*|сравн\p{L}*|лучш\p{L}*|топ|рейтинг\p{L}*|обзор\p{L}*|вариант\p{L}*|рекомендац\p{L}*|источник\p{L}*|интернет\p{L}*|каталог\p{L}*|официальн\p{L}*|цена\p{L}*|цен[ыум]|стоимост\p{L}*|стоит|купить|заказать|наличи\p{L}*|актуальн\p{L}*|все|всё|котор\p{L}*|ним|них|него|неё|эти|мне|просто|good|all|the|that|which|those|better|best|top|ratings?|recommendations?|compare|find|search|exact|online|latest|current|costs?|prices?|pricing|stock|catalog(?:ue)?|sources?|official|баға\p{L}*|қанша|тұрады|тауып|ізде\p{L}*|үздік)$/u;
const nonTopicTail = /(?:[,;.!?]\s*|\s+)(?:и\s+|and\s+)?(?:запиши|сохрани|составь|оформи|создай|добавь|положи|выгрузи|экспортируй|save|write|put|export|жазып бер|сақта)(?=\s)[\s\S]*$/iu;
const placeWord = /^(?:город\p{L}*|city|област\p{L}*|region)$/u;
const genericPlace = /(?:^|\s)(?:в|во|in)\s+(?:(?:г(?:ороде)?\.?|city of)\s+)?(\p{Lu}[\p{L}'’.-]{2,}(?:[- ]\p{Lu}[\p{L}'’.-]{1,}){0,2})(?=$|[\s,;.!?])/u;
const placeAliases: Array<{ match: RegExp; name: string }> = [
  // City spellings, not provider/domain allowlists. Includes colloquial names.
  { match: /(?<!\p{L})(?:санкт[\s‑–-]*петербург\p{L}*|петербург\p{L}*|питер(?:[аеуыом])?|с[.\s]*пб|(?:saint|st\.?)\s*[- ]?\s*petersburg)(?!\p{L})/iu, name: "Санкт-Петербург" },
  { match: /(?<!\p{L})(?:москв\p{L}*|moscow)(?!\p{L})/iu, name: "Москва" },
  { match: /(?<!\p{L})(?:алматы|алма[\s-]*ата|almaty)(?!\p{L})/iu, name: "Алматы" },
  { match: /(?<!\p{L})(?:астан[аеуы]|astana)(?!\p{L})/iu, name: "Астана" },
];

function related(word: string, token: string): boolean {
  if (word === token) return true;
  if (/^[a-z0-9]+$/u.test(token)) return Math.min(word.length, token.length) >= 3 &&
    (word === token + "s" || word === token + "es" || token === word + "s" || token === word + "es");
  // Allow common Cyrillic inflections without matching unrelated short words.
  return Math.min(word.length, token.length) >= 5 && word.slice(0, 5) === token.slice(0, 5);
}

function evidenceNeed(query: string) {
  const topic = query.replace(/https?:\/\/[^\s<>]+/giu, " ").replace(nonTopicTail, "").trim();
  const words = (value: string) => queryTokens(value).filter(value => !researchStop.test(value) && !placeWord.test(value));
  // Recognize aliases when they occur as an explicit location, not when a city
  // is simply the topic (e.g. "history of St Petersburg").
  const alias = placeAliases.find(({ match }) => {
    const at = topic.search(match);
    return at >= 0 && /(?:\b(?:in|near)|(?<!\p{L})(?:в|во|для|рядом с|около))(?:\s+(?:городе|г\.?))?\s*$/iu.test(topic.slice(0, at));
  });
  const generic = !alias && topic.match(genericPlace);
  const location = alias?.name || (generic ? generic[1]!.replace(/[.,]+$/u, "") : "");
  const subject = alias ? topic.replace(alias.match, " ") : generic ? topic.replace(generic[0], " ") : topic;
  const terms = words(subject).slice(0, 12);
  const hasPlace = (value: string) => {
    if (alias) return alias.match.test(value);
    const expected = words(location);
    const actual = queryTokens(value);
    return expected.length > 0 && expected.every(term => actual.some(word => related(word, term)));
  };
  const hits = (value: string) => {
    const actual = queryTokens(value);
    return terms.filter(term => actual.some(word => related(word, term))).length;
  };
  const minimum = Math.max(1, Math.ceil(terms.length / 2));
  return { topic, location, terms, hasPlace, hits, minimum };
}

function excerpts(text: string, title: string, priceTask: boolean, need: ReturnType<typeof evidenceNeed>, direct: boolean) {
  const clean = text.replace(/\s+/gu, " ").trim();
  if (!clean || (!direct && need.location && !need.hasPlace(clean))) return [];
  const titleLocal = need.location && need.hasPlace(title);
  const qualifies = (value: string) => direct || (need.hits(value) >= need.minimum &&
    (!need.location || titleLocal || need.hasPlace(value)));
  if (priceTask) {
    const found: string[] = [];
    let after = -1;
    for (const m of clean.matchAll(priceToken)) {
      const start = m.index ?? 0;
      if (start < after) continue;
      const end = Math.min(clean.length, start + m[0].length + 85);
      const around = clean.slice(Math.max(0, start - 105), end).trim();
      if (!qualifies(around)) continue;
      after = end;
      found.push(around);
      if (found.length === 8) break;
    }
    return found;
  }
  if (clean.length < 100) return [];
  if (direct) return [clean.slice(0, 650)];

  // Find the best local window; common unrelated headers and navigation from
  // the beginning of a fetched page should not become the evidence excerpt.
  const windows: Array<{ text: string; weight: number }> = [];
  for (let offset = 0; offset < clean.length; offset += 325) {
    const excerpt = clean.slice(offset, offset + 650).trim();
    if (excerpt.length < 100 || !qualifies(excerpt)) continue;
    const matches = need.hits(excerpt);
    windows.push({ text: excerpt, weight: matches * 2 + (need.location && need.hasPlace(excerpt) ? 2 : 0) });
  }
  return windows.sort((a, b) => b.weight - a.weight).slice(0, 1).map(item => item.text);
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
  // Use the original user intent for validation, taking the planner's cleaned
  // research query only when the original is a context-dependent continuation.
  const original = evidenceNeed(query);
  const need = original.terms.length ? original : evidenceNeed(refinedQuery || query);
  const cleanTopic = searchQuery(need.topic);
  const localized = need.location && need.terms.length ? [need.terms.join(" "), need.location].join(" ") : "";
  const preferredQuery = searchQuery(refinedQuery || "") || localized || cleanTopic || query;
  const firstTarget = localized || cleanTopic || preferredQuery;
  const english = !/[\p{Script=Cyrillic}]/u.test(firstTarget);
  const refinement = priceTask ? (english ? "catalog prices" : "каталог цены")
    : need.location ? (english ? "services official site" : "услуги официальный сайт")
    : (english ? "official sources" : "официальные источники");
  const retryQuery = searchQuery(firstTarget === preferredQuery ? `${firstTarget} ${refinement}` : firstTarget);
  const queries = [...new Set([preferredQuery, retryQuery].filter(Boolean))];
  try {
    for (const [queryIndex, ask] of queries.entries()) {
      budget.throwIfAborted();
      // First query cannot consume all seven reads: reserve time/opportunity
      // to try different results on the same selected engine.
      const maxReads = queryIndex === 0 && queries.length > 1 ? 4 : 7;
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
        const site = sourceSite(item.address.href);
        if (!seen.has(item.address.href) && !diverse.has(site)) diverse.set(site, item);
      }
      const isDirect = (address: URL) => !!requested && address.href === requested.href.split("#")[0];
      const score = ({ source, address }: (typeof candidates)[number]) =>
        isDirect(address) ? 100
          : need.hits(source.title) * 3 + need.hits(source.snippet) +
            (need.location && need.hasPlace(source.title + " " + source.snippet) ? 3 : 0) -
            (checkedHosts.has(sourceSite(address.href)) ? 4 : 0);
      const preferred = [...diverse.values()].sort((a, b) => score(b) - score(a));
      for (const { source, address } of [...preferred, ...candidates]) {
        budget.throwIfAborted();
        if (pageCount >= maxReads || pages.size >= 4) break;
        if (seen.has(address.href)) continue;
        seen.add(address.href);
        checkedHosts.add(sourceSite(address.href));
        const reading = { id: `research-page-${pageCount++}`, tool: "fetch_url", label: "Проверяю страницу", detail: address.hostname };
        progress({ ...reading, status: "running" });
        const page = await open(address.href, budget).catch(() => ({} as { text?: string }));
        const quotes = excerpts(page.text || "", source.title, priceTask, need, isDirect(address));
        if (quotes.length) pages.set(address.href, { source: { ...source, snippet: quotes[0] }, excerpts: quotes });
        progress({ ...reading, status: quotes.length ? "done" : "error" });
      }
      const sourceSites = new Set([...pages.values()].map(item => sourceSite(item.source.url)));
      if (sourceSites.size >= 2 || pages.size >= 4 || pageCount >= 7) break;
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
    evidence: [...pages.values()],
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
