export type AiBenchScore = {
  id: string;
  name: string;
  value: number;
  category?: string;
  maxScore?: number;
  unit?: string;
  sourceUrl?: string;
};

export type EpochModelFacts = {
  organization?: string;
  publicationDate?: string;
  parameters?: number;
  eci?: number;
  eciLow?: number;
  eciHigh?: number;
};

export type AiBenchModel = {
  id: string;
  name: string;
  kind: "chat" | "image";
  premium: boolean;
  benchSlug?: string;
  provider?: string;
  contextWindow?: number;
  releaseDate?: string;
  /** BenchGecko's published aggregate index, not an estimated win rate. */
  score?: number;
  /** USD per 1 million tokens for chat; not VVVion billing. */
  priceInput?: number;
  priceOutput?: number;
  openSource?: boolean;
  benchmarkType?: string;
  benchmarks: AiBenchScore[];
  epoch?: EpochModelFacts;
  official?: { developer: string; contextWindow?: number; sourceUrl: string };
};

export type AiBenchCatalog = {
  source: {
    name: "BenchGecko";
    url: "https://benchgecko.ai";
    asOf?: string;
    fetchedAt?: string;
    stale: boolean;
  };
  models: AiBenchModel[];
};
