import { rankSources, searchQuery, needsFreshness, type WebSource } from "./search-rank.ts";
import type { SearchEngine } from "./search-engine";
import type { SearchAttempt, SearchSummary } from "./search-types";
export type SearchResult = { sources: WebSource[]; summary: SearchSummary };
export class SearchFailure extends Error {
  readonly status: SearchAttempt["status"];
  constructor(status: SearchAttempt["status"]) {
    super(status);
    this.status = status;
  }
}
type FetchEngine = (engine: SearchEngine, query: string, signal: AbortSignal) => Promise<WebSource[]>;

function copyResult(result: SearchResult, cached = false): SearchResult {
  return {
    sources: result.sources.map(source => ({ ...source })),
    summary: {
      ...result.summary,
      cached,
      used: [...result.summary.used],
      attempts: result.summary.attempts.map(attempt => ({ ...attempt })),
    },
  };
}

/** The selected provider is an explicit constraint, not a priority hint. */
export function createSearchService(
  fetchEngine: FetchEngine,
  options: { budgetMs?: number; now?: () => number } = {},
) {
  // New service instances start cold; no formerly blended results can enter this cache.
  const cache = new Map<string, { expires: number; result: SearchResult }>();
  const now = options.now ?? Date.now;
  return async (
    rawQuery: string,
    requested: SearchEngine = "duck",
    parent?: AbortSignal,
  ): Promise<SearchResult> => {
    parent?.throwIfAborted();
    const query = searchQuery(rawQuery);
    const key = JSON.stringify([requested, query]);
    const hit = cache.get(key);
    if (hit && hit.expires > now()) return copyResult(hit.result, true);
    if (hit) cache.delete(key);

    const start = now();
    const attempts: SearchAttempt[] = [];
    let sources: WebSource[] = [];
    if (query.length >= 2) {
      const controller = new AbortController();
      const budget = setTimeout(() => controller.abort(), options.budgetMs ?? 12000);
      const signal = parent ? AbortSignal.any([parent, controller.signal]) : controller.signal;
      let onAbort: (() => void) | undefined;
      try {
        // Keep the public deadline even if a future adapter overlooks cancellation.
        const aborted = new Promise<never>((_, reject) => {
          onAbort = () => reject(signal.reason);
          signal.addEventListener("abort", onAbort, { once: true });
          if (signal.aborted) onAbort();
        });
        const request = Promise.resolve().then(() => {
          signal.throwIfAborted();
          return fetchEngine(requested, query, signal);
        });
        const raw = await Promise.race([request, aborted]);
        parent?.throwIfAborted();
        sources = rankSources(query, raw.map(source => ({ ...source, engine: requested })), 6);
        attempts.push({
          engine: requested, status: sources.length ? "ok" : "empty",
          count: sources.length, ms: now() - start,
        });
      } catch (error) {
        parent?.throwIfAborted();
        attempts.push({
          engine: requested,
          status: signal.aborted ? "timeout" : error instanceof SearchFailure ? error.status : "error",
          count: 0, ms: now() - start,
        });
      } finally {
        clearTimeout(budget);
        if (onAbort) signal.removeEventListener("abort", onAbort);
        controller.abort();
      }
    }
    parent?.throwIfAborted();
    const result: SearchResult = { sources, summary: {
      query, requested,
      used: sources.length ? [requested] : [],
      status: sources.length ? "found" : !attempts.length || attempts[0]?.status === "empty" ? "empty" : "unavailable",
      durationMs: now() - start,
      checkedAt: new Date(now()).toISOString(),
      attempts,
    } };
    if (sources.length) {
      if (cache.size >= 128) cache.delete(cache.keys().next().value!);
      cache.set(key, { expires: now() + (needsFreshness(query) ? 15000 : 45000), result });
    }
    return copyResult(result);
  };
}
