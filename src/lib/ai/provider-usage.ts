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
