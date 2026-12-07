import { listImageModels, listModels } from "@/lib/social/admin";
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
  const [chat, image] = await Promise.all([listModels(), listImageModels()]);
  const listed = new Map<string, Pick<AiBenchModel, "id" | "name" | "kind" | "premium">>();
  for (const model of chat) {
    listed.set(model.name, { id: model.name, name: model.displayName, kind: "chat", premium: model.premiumOnly });
  }
  for (const model of image) {
    if (model.name.toLowerCase().startsWith("service:") || listed.has(model.name)) continue;
    listed.set(model.name, { id: model.name, name: model.displayName, kind: "image", premium: false });
  }
  const [{ result, stale }, epoch] = await Promise.all([
    listed.size ? readSnapshot() : { result: undefined, stale: false },
    listed.size ? readEpoch() : { facts: undefined, scores: undefined },
  ]);
  return {
    source: {
      name: "BenchGecko", url: BENCH_ORIGIN, stale,
      asOf: result?.snapshot.asOf, fetchedAt: result ? new Date(result.fetchedAt).toISOString() : undefined,
    },
    models: joinBenchModels([...listed.values()], result?.snapshot.models ?? []).map(model => joinEpoch(addOfficialModelFacts(model), epoch.facts, epoch.scores)),
  };
}
