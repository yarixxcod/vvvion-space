import type { Usage } from "./types";

type Price = {
  inputUsdPerMillion: number;
  outputUsdPerMillion: number;
  cachedInputUsdPerMillion?: number;
};
const maxRate = 100_000;

function unitRate(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= maxRate;
}

export function configuredProviderPrices(raw: string | undefined) {
  const result = new Map<string, Price>();
  if (!raw || raw.length > 64 * 1024) return result;
  try {
    const rows: unknown = JSON.parse(raw);
    if (!Array.isArray(rows) || rows.length > 500) return result;
    const duplicate = new Set<string>();
    for (const row of rows) {
      const { id, upstream, inputUsdPerMillion, outputUsdPerMillion, cachedInputUsdPerMillion } = row ?? {};
      if (typeof id !== "string" || !id || id.length > 160 || typeof upstream !== "string" || !upstream ||
        upstream.length > 160 || !unitRate(inputUsdPerMillion) || !unitRate(outputUsdPerMillion) ||
        (cachedInputUsdPerMillion !== undefined && !unitRate(cachedInputUsdPerMillion))) continue;
      const key = JSON.stringify([id, upstream]);
      if (result.has(key)) {
        duplicate.add(key);
        result.delete(key);
      }
      if (!duplicate.has(key)) result.set(key, { inputUsdPerMillion, outputUsdPerMillion, cachedInputUsdPerMillion });
    }
  } catch { /* No prices are safer than a guess. */ }
  return result;
}

export function reportedProviderCost(
  prices: ReadonlyMap<string, Price>, id: string, upstream: string, usage: Usage,
): number | undefined {
  const price = prices.get(JSON.stringify([id, upstream]));
  const { prompt_tokens: prompt, completion_tokens: completion, cached_tokens: cached } = usage;
  if (!price || prompt == null || completion == null) return undefined;
  const { inputUsdPerMillion, outputUsdPerMillion, cachedInputUsdPerMillion } = price;
  const differentRate = cachedInputUsdPerMillion != null && cachedInputUsdPerMillion !== inputUsdPerMillion;
  // A discounted rate with unknown cache hits cannot be estimated reliably.
  if (differentRate && (cached == null || cached > prompt)) return undefined;
  const inputUsd = differentRate
    ? (prompt - (cached ?? 0)) * inputUsdPerMillion + (cached ?? 0) * cachedInputUsdPerMillion
    : prompt * inputUsdPerMillion;
  return (inputUsd + completion * outputUsdPerMillion) / 1_000_000;
}
