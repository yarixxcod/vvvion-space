import type { AiBenchModel, AiBenchScore } from "./bench-types.ts";

type Entry = Omit<AiBenchModel, "id" | "name" | "kind" | "premium"> & { benchSlug: string; label: string };
export type BenchSnapshot = { asOf?: string; models: Entry[]; complete: boolean };

const slug = (value: unknown) => typeof value === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) && value.length <= 150 ? value : undefined;
const text = (v: unknown, limit = 100) => typeof v === "string" ? v.trim().slice(0, limit) || undefined : undefined;
const object = (v: unknown): Record<string, unknown> => v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {};
const bounded = (v: unknown, min: number, max: number) => typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? v : undefined;
const positiveInt = (v: unknown, max: number) => Number.isSafeInteger(v) ? bounded(v, 1, max) : undefined;
export const date = (v: unknown) => typeof v === "string" && /^\d{4}-\d\d-\d\d$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v ? v : undefined;
const labelOf = (id: string) => id.split("-").map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");

function sourceUrl(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 500) return undefined;
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password && !url.port) return url.href;
  } catch { /* no source URL to expose */ }
  return undefined;
}
type BenchMeta = Pick<AiBenchScore, "name" | "category" | "maxScore" | "unit" | "sourceUrl">;

export function parseBenchDefinitions(value: unknown): Map<string, BenchMeta> {
  const data = object(value).data;
  const rows = Array.isArray(data) ? data.slice(0, 500) : [];
  const result = new Map<string, BenchMeta>();
  for (const item of rows) {
    const row = object(item);
    const id = slug(row.slug);
    if (!id || result.has(id)) continue;
    result.set(id, {
      name: text(row.name) ?? labelOf(id),
      category: text(row.category, 50),
      maxScore: bounded(row.max_score, 0, 100_000),
      unit: text(row.unit, 24),
      sourceUrl: sourceUrl(row.source_url ?? object(row.source).url) ?? `https://benchgecko.ai/benchmark/${id}`,
    });
  }
  return result;
}

export function parseBenchPage(value: unknown, definitions: Map<string, BenchMeta>, expectedPage: number) {
  const page = object(value);
  const meta = object(page.meta);
  if (page.source !== "BenchGecko" || !Array.isArray(page.data) || meta.page !== expectedPage
      || positiveInt(meta.limit, 200) === undefined || positiveInt(meta.pages, 500) === undefined) {
    throw new Error("Unexpected BenchGecko model page");
  }
  const models = page.data.slice(0, 200).flatMap(raw => {
    const row = object(raw);
    const benchSlug = slug(row.slug);
    const label = text(row.name, 150);
    if (!benchSlug || !label) return [];
    const price = object(row.pricing);
    const benchmarks: AiBenchScore[] = [];
    for (const [key, rawScore] of Object.entries(object(row.scores)).slice(0, 200)) {
      const id = slug(key);
      const value = bounded(rawScore, -100_000, 100_000);
      if (!id || value === undefined) continue;
      const meta = definitions.get(id);
      benchmarks.push({
        id, value, name: meta?.name ?? labelOf(id), category: meta?.category,
        maxScore: meta?.maxScore, unit: meta?.unit, sourceUrl: meta?.sourceUrl ?? `https://benchgecko.ai/benchmark/${id}`,
      });
    }
    return [{
      benchSlug, label, benchmarks, provider: text(row.provider),
      contextWindow: positiveInt(row.context_window, 20_000_000), releaseDate: date(row.release_date),
      score: bounded(row.avg_score, 0, 100), priceInput: bounded(price.input, 0, 100_000),
      priceOutput: bounded(price.output, 0, 100_000),
      openSource: typeof row.is_open_source === "boolean" ? row.is_open_source : undefined,
      benchmarkType: text(row.model_type, 48),
    }];
  });
  if (page.data.length && !models.length) throw new Error("No valid BenchGecko model rows");
  return { models, asOf: date(page.as_of), pages: meta.pages as number };
}

const normalized = (name: string) => name.normalize("NFKD").toLowerCase().replace(/\p{M}+/gu, "")
  .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
export const variantEquivalent = (key: string) => key.replace(/^(deepseek)-v(?=\d)/, "$1-");
const namespaces = new Set(["anthropic", "openai", "google", "meta-llama", "deepseek", "deepseek-ai", "qwen", "z-ai", "mistralai", "x-ai", "moonshotai", "minimax", "cohere", "nvidia"]);

function possibleKeys(value: string) {
  const parts = value.trim().split("/");
  if (parts.length === 2 && namespaces.has(parts[0].toLowerCase())) return [normalized(parts[1])];
  return parts.length === 1 ? [normalized(parts[0])] : [];
}
/**
 * The public label tells customers which model they are selecting. IDs used by
 * the chat runtime can be historical/pinned slots (e.g. grok-4.5 for DeepSeek).
 * Never attach facts to a different label simply because the old slot matches.
 */
export function publicBenchKeys(name: string) {
  return [...new Set(possibleKeys(name.replace(/^baidu\//i, "")).flatMap(key => [key, variantEquivalent(key)]))]
    .filter(key => key.length >= 3);
}

const excludedChatType = /(?:^|[-_\s])(?:image|audio|video|embedding|rerank|speech)(?:$|[-_\s])/i;
type LocalRef = Pick<AiBenchModel, "id" | "name" | "kind" | "premium">;

/** Exact name/slug, with a narrow spelling equivalence. Never fuzzy-match a number or variant. */
export function joinBenchModels(local: LocalRef[], records: BenchSnapshot["models"]): AiBenchModel[] {
  const bySlug = new Map(records.map(row => [row.benchSlug, row]));
  const byName = new Map<string, Set<Entry>>();
  const add = (key: string, item: Entry) => {
    if (!key) return;
    const found = byName.get(key) ?? new Set<Entry>();
    found.add(item);
    byName.set(key, found);
  };
  for (const row of records) {
    add(normalized(row.label), row);
    add(variantEquivalent(normalized(row.label)), row);
    add(variantEquivalent(row.benchSlug), row);
  }
  return local.map(row => {
    const matches = new Set<Entry>();
    let ambiguous = false;
    for (const key of publicBenchKeys(row.name)) {
      if (!key) continue;
      const exact = bySlug.get(key);
      if (exact) { matches.add(exact); continue; }
      const entries = byName.get(key) ?? byName.get(variantEquivalent(key));
      if (entries?.size === 1) matches.add([...entries][0]);
      if (entries && entries.size > 1) ambiguous = true;
    }
    if (ambiguous || matches.size !== 1) return { ...row, benchmarks: [] };
    const selected = [...matches][0];
    const type = selected.benchmarkType ?? "";
    if ((row.kind === "chat" && excludedChatType.test(type))
        || (row.kind === "image" && !/(?:^|[-_\s])image(?:$|[-_\s])/i.test(type))) return { ...row, benchmarks: [] };
    // The source lists token-based prices; don't put them on image entries.
    const { label: _label, priceInput, priceOutput, contextWindow, ...entry } = selected;
    return { ...row, ...entry, ...(row.kind === "chat" ? { priceInput, priceOutput, contextWindow } : {}) };
  });
}

/** Routing advisory uses actual upstream identity, not display-label matching or hard overrides. */
export function readExactBenchContext(upstreamId: string, snapshot: BenchSnapshot | undefined): number | undefined {
  if (!snapshot?.complete) return undefined;
  const actual = upstreamId.trim();
  if (actual.length > 160 || !/^[a-z0-9._-]+(?:\/[a-z0-9._-]+)?$/i.test(actual)) return undefined;
  const [key] = possibleKeys(actual);
  if (!key) return undefined;
  const rows = snapshot.models.filter(entry => entry.benchSlug === key);
  if (rows.length !== 1 || excludedChatType.test(rows[0].benchmarkType ?? "")) return undefined;
  const limit = rows[0].contextWindow;
  return limit !== undefined && limit >= 2_000 ? limit : undefined;
}
