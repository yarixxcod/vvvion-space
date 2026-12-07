import test from "node:test";
import assert from "node:assert/strict";
import { benchModelOptions } from "../src/lib/ai/bench-selector.ts";

const options = [
  { value: "missing", label: "Missing" },
  { value: "premium", label: "Atlas Pro", premium: true, locked: true },
  { value: "free", label: "Atlas Base" },
  { value: "new", label: "Nova" },
  { value: "zero", label: "Zero" },
];
const metadata = new Map([
  ["premium", { contextWindow: 64_000, score: 91, releaseDate: "2025-01-01" }],
  ["free", { contextWindow: 120_000, score: 78, releaseDate: "2024-09-01" }],
  ["new", { score: 78, releaseDate: "2025-03-01" }],
  ["zero", { score: 0, releaseDate: "not a date" }],
  ["irrelevant", { score: 100 }],
]);
function sort(order, plan = "all", query = "") {
  return benchModelOptions(options, metadata, { order, plan, query }).map(item => item.value);
}
test("sorts descending by each reported measure; unknown stays below valid zero", () => {
  assert.deepEqual(sort("strength"), ["premium", "free", "new", "zero", "missing"]);
  assert.deepEqual(sort("context"), ["free", "premium", "missing", "new", "zero"]);
  assert.deepEqual(sort("newest"), ["new", "premium", "free", "missing", "zero"]);
});
test("filters by VVVion access class and text, preserving the source options and lock flag", () => {
  assert.deepEqual(sort("strength", "free", "atlas"), ["free"]);
  assert.deepEqual(sort("context", "premium", "premium"), ["premium"]);
  assert.ok(benchModelOptions(options, metadata, { plan: "premium", query: "" })[0].locked);
  assert.deepEqual(sort(undefined), ["missing", "premium", "free", "new", "zero"]);
  assert.equal(options[0].value, "missing");
});
