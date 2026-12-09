import type { Usage } from "./types";

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function tokens(value: unknown): number | undefined {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= 100_000_000
    ? value : undefined;
}

/** OpenAI-compatible cache hits are part of input, not extra tokens.
 * Unknown cache usage is absent rather than an assumed zero.
 */
export function parseProviderUsage(raw: unknown): Usage | undefined {
  const usage = record(raw);
  const prompt = tokens(usage.prompt_tokens ?? usage.promptTokens ?? usage.input_tokens);
  const completion = tokens(usage.completion_tokens ?? usage.completionTokens ?? usage.output_tokens);
  const total = tokens(usage.total_tokens ?? usage.totalTokens) ??
    (prompt != null && completion != null ? prompt + completion : undefined);
  if (prompt == null && completion == null && total == null) return undefined;
  const cache = tokens(record(usage.prompt_tokens_details ?? usage.input_tokens_details).cached_tokens ??
    usage.prompt_cache_hit_tokens ?? usage.cached_tokens);
  const reasoning = tokens(record(usage.completion_tokens_details ?? usage.output_tokens_details).reasoning_tokens);
  return {
    ...(prompt == null ? {} : { prompt_tokens: prompt }),
    ...(completion == null ? {} : { completion_tokens: completion }),
    ...(total == null ? {} : { total_tokens: total }),
    ...(reasoning == null ? {} : { reasoning_tokens: reasoning }),
    ...(cache == null || (prompt != null && cache > prompt) ? {} : { cached_tokens: cache }),
  };
}

export const headerLatencyBuckets = [250, 1000, 3000, 10000, 30000] as const;
/** An interval's upper bound, not an exact percentile; null means no sample. */
export function headerLatencyUpperBound(count: number, cumulative: readonly number[], percentile: number) {
  if (count <= 0) return null;
  const index = cumulative.findIndex((n) => n >= Math.ceil(count * percentile));
  return headerLatencyBuckets[index] ?? ">30000";
}


/** Reported output tokens divided by the observed generation interval (not
 * request latency). Buffered, partial and unmetered responses have no sample. */
export function generationTokensPerSecond(tokens: number | undefined, firstMs: number, lastMs: number) {
  const elapsed = lastMs - firstMs;
  if (!tokens || elapsed < 25 || elapsed > 600_000 || !Number.isFinite(elapsed)) return undefined;
  return tokens * 1000 / elapsed;
}

export function providerErrorCode(status?: number, error?: unknown): string {
  if (status != null && Number.isInteger(status) && status >= 300 && status <= 599) return String(status);
  return error instanceof Error && error.name === "TimeoutError" ? "timeout" : "network";
}


export function summarizeProviderErrors(buckets: Record<string, number>[], total: number) {
  const classified = new Map<string, number>();
  for (const bucket of buckets) {
    for (const [code, count] of Object.entries(bucket)) {
      if (!/^(?:[345]\d{2}|network|timeout|stream|empty)$/.test(code) || !Number.isSafeInteger(count) || count < 1) continue;
      classified.set(code, (classified.get(code) ?? 0) + count);
    }
  }
  const rows = Array.from(classified, ([code, count]) => ({ code, count }))
    .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));
  const unknown = total - rows.reduce((sum, row) => sum + row.count, 0);
  if (unknown > 0) rows.push({ code: "unknown", count: unknown });
  return rows;
}
