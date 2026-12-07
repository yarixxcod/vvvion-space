import type { AiBenchModel } from "./bench-types.ts";

export const RATING_SOURCES = ["benchgecko", "epoch"] as const;
export type RatingSource = typeof RATING_SOURCES[number];
export type RatingMode = "best" | RatingSource;
export type BenchRating = { source: RatingSource; value: number };
type RatingData = Pick<AiBenchModel, "score" | "epoch">;

export function benchRating(model: RatingData | undefined, mode: RatingMode = "best"): BenchRating | undefined {
  if (mode !== "epoch" && typeof model?.score === "number" && Number.isFinite(model.score))
    return { source: "benchgecko", value: model.score };
  if (mode !== "benchgecko" && typeof model?.epoch?.eci === "number" && Number.isFinite(model.epoch.eci))
    return { source: "epoch", value: model.epoch.eci };
}
export function compareBenchRating(a?: BenchRating, b?: BenchRating) {
  if (!a) return b ? 1 : 0;
  if (!b) return -1;
  // Unlike scales cannot be sorted against one another numerically. In “best
  // available”, each source forms its own group, preserving existing precedence.
  if (a.source !== b.source) return RATING_SOURCES.indexOf(a.source) - RATING_SOURCES.indexOf(b.source);
  return b.value - a.value;
}
export function ratingSourceLabel(source: RatingSource) {
  return source === "epoch" ? "Epoch AI · ECI" : "BenchGecko";
}
export function benchContext(model: Pick<AiBenchModel, "contextWindow" | "official"> | undefined) {
  return model?.contextWindow ?? model?.official?.contextWindow;
}
export function benchRelease(model: Pick<AiBenchModel, "releaseDate" | "epoch"> | undefined) {
  return model?.releaseDate ?? model?.epoch?.publicationDate;
}
