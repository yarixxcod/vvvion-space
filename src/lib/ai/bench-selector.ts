import type { AiBenchModel } from "./bench-types";
import { benchContext, benchRating, benchRelease, compareBenchRating } from "./bench-rating.ts";

export type ModelOrder = "strength" | "context" | "newest";
export type ModelPlan = "all" | "free" | "premium";
type Option = { value: string; label: string; premium?: boolean };
type Ranking = Pick<AiBenchModel, "score" | "contextWindow" | "releaseDate" | "epoch" | "official">;

function metric(model: Ranking | undefined, order: ModelOrder): number | undefined {
  const date = benchRelease(model);
  const value = order === "context" ? benchContext(model)
    : date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? Date.parse(date) : undefined;
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

/** Preserve the runtime catalog's order for ties and models without reported data. */
export function benchModelOptions<T extends Option>(
  options: readonly T[],
  metadata: ReadonlyMap<string, Ranking>,
  { order, plan, query }: { order?: ModelOrder; plan: ModelPlan; query: string },
): T[] {
  const q = query.trim().toLowerCase();
  const shown = options.filter((item) =>
    (plan === "all" || Boolean(item.premium) === (plan === "premium")) &&
    (!q || item.label.toLowerCase().includes(q) || item.value.toLowerCase().includes(q) ||
      Boolean(item.premium && "vvvion premium премиум".includes(q))),
  );
  if (!order) return shown;
  if (order === "strength") {
    const ratings = new Map(shown.map(item => [item.value, benchRating(metadata.get(item.value))]));
    return shown.sort((a, b) => compareBenchRating(ratings.get(a.value), ratings.get(b.value)));
  }
  const rank = new Map(shown.map(item => [item.value, metric(metadata.get(item.value), order)]));
  return shown.sort((a, b) => {
    const left = rank.get(a.value);
    const right = rank.get(b.value);
    if (left === undefined) return right === undefined ? 0 : 1;
    if (right === undefined) return -1;
    return right - left;
  });
}
