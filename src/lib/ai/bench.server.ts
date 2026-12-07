import { listModels } from "@/lib/social/admin";
import { createBenchCache, BENCH_ORIGIN } from "./bench-cache";
import { joinBenchModels, readExactBenchContext } from "./bench-data";
import { createEpochCache, joinEpoch } from "./epoch-data";
import { addOfficialModelFacts } from "./model-official";
import type { AiBenchCatalog, AiBenchModel } from "./bench-types";

const readSnapshot = createBenchCache();
const readEpoch = createEpochCache();

/** Use only as a lower cap for an otherwise unverified provider route. */
export function peekBenchContext(upstreamId: string): number | undefined {
  return readExactBenchContext(upstreamId, readSnapshot.peekFresh());
}

export async function readAiBench(): Promise<AiBenchCatalog> {
  // The chat roster includes models with visual input but text output. Image
  // generators are a separate catalog and have no place in text comparisons.
  const listed = (await listModels()).map((model): Pick<AiBenchModel, "id" | "name" | "kind" | "premium"> => ({
    id: model.name, name: model.displayName, kind: "chat", premium: model.premiumOnly,
  }));
  const [{ result, stale }, epoch] = await Promise.all([
    listed.length ? readSnapshot() : { result: undefined, stale: false },
    listed.length ? readEpoch() : { facts: undefined, scores: undefined },
  ]);
  return {
    source: {
      name: "BenchGecko", url: BENCH_ORIGIN, stale,
      asOf: result?.snapshot.asOf, fetchedAt: result ? new Date(result.fetchedAt).toISOString() : undefined,
    },
    models: joinBenchModels(listed, result?.snapshot.models ?? []).map(model => joinEpoch(addOfficialModelFacts(model), epoch.facts, epoch.scores)),
  };
}
