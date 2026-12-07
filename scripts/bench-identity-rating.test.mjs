import test from "node:test";
import assert from "node:assert/strict";
import { joinEpoch, parseEpochEci, parseEpochModels } from "../src/lib/ai/epoch-data.ts";
import { addOfficialModelFacts } from "../src/lib/ai/model-official.ts";
import { benchModelOptions } from "../src/lib/ai/bench-selector.ts";
import { benchRating, benchContext, benchRelease } from "../src/lib/ai/bench-rating.ts";

const model = (id, name) => ({ id, name, kind: "chat", premium: false, benchmarks: [] });

test("uses exact external model name instead of the runtime Grok slot across Epoch datasets", () => {
  const facts = parseEpochModels("Model,Organization,Publication date,Parameters\nGrok 4.5,xAI,2026-07-08,1.5e12\nGrok 4.7,xAI,2026-09-21,2.1e12\nDeepSeek V4.1 Flash,DeepSeek,2026-09-09,\nDeepSeek V4.1 Flash 1017,DeepSeek,2026-10-17,\n");
  const scores = parseEpochEci("Model,Display name,model_versions,eci,eci_ci_low,eci_ci_high\nGrok 4.5,Grok 4.5,,154.88,153.11,156.83\nDeepSeek V4.1 Flash,DeepSeek V4.1 Flash,,156.86,155,158.87\nDeepSeek V4.1 Flash 1017,DeepSeek V4.1 Flash 1017,,159.23,157.07,161.6\n");
  const deepseek = joinEpoch(addOfficialModelFacts(model("grok-4.5", "DeepSeek-4.1 Flash")), facts, scores);
  assert.equal(deepseek.epoch.organization, "DeepSeek");
  assert.equal(deepseek.epoch.parameters, undefined);
  assert.equal(deepseek.epoch.eci, 156.86);
  assert.equal(benchRelease(deepseek), "2026-09-09");
  assert.equal(benchContext(deepseek), 1_048_576);
  const ernie = joinEpoch(addOfficialModelFacts(model("grok-4.7", "Ernie-5.5-flash")), facts, scores);
  assert.equal(ernie.epoch, undefined);
  assert.equal(ernie.official.developer, "Baidu");
  assert.equal(benchContext(ernie), 1_000_000);
  assert.equal(benchRating(ernie), undefined);
  assert.equal(joinEpoch(addOfficialModelFacts(model("grok-4.5", "DeepSeek 4.1 Pro")), facts, scores).official, undefined);
});

test("best available rating uses both sources but only sorts within each scale", () => {
  const metadata = new Map([
    ["unknown", {}],
    ["bench-zero", { score: 0, epoch: { eci: 500 } }],
    ["epoch-1", { epoch: { eci: 100 } }],
    ["epoch-2", { epoch: { eci: 200 } }],
  ]);
  const options = [...metadata.keys()].map(value => ({ value, label: value }));
  assert.deepEqual(benchModelOptions(options, metadata, { order: "strength", plan: "all", query: "" }).map(x => x.value), ["bench-zero", "epoch-2", "epoch-1", "unknown"]);
  assert.deepEqual(benchRating(metadata.get("bench-zero")), { source: "benchgecko", value: 0 });
  assert.deepEqual(benchRating(metadata.get("bench-zero"), "epoch"), { source: "epoch", value: 500 });
  assert.equal(benchRating(metadata.get("epoch-1"), "benchgecko"), undefined);
});
