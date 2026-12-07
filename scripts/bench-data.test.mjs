import test from "node:test";
import assert from "node:assert/strict";
import { parseBenchDefinitions, parseBenchPage, joinBenchModels, readExactBenchContext } from "../src/lib/ai/bench-data.ts";
import { createBenchCache, readBenchSnapshot } from "../src/lib/ai/bench-cache.ts";

const makePage = (data, page = 1, pages = 1) => ({ source: "BenchGecko", as_of: "2026-12-07", data, meta: { limit: 200, page, pages } });
const makeRow = (slug = "deepseek-v4-1-flash", fields = {}) => ({
  slug, name: "DeepSeek V4.1 Flash", provider: "DeepSeek", context_window: 1048576,
  avg_score: 55.7, release_date: "2026-09-10", model_type: "multimodal", is_open_source: false,
  pricing: { input: 0, output: 0.48 }, scores: { "gpqa-diamond": 52, "anli": 0, bad: "70", nullish: null }, ...fields,
});
const definitions = parseBenchDefinitions({ data: [
  { slug: "gpqa-diamond", name: "GPQA Diamond", category: "reasoning", max_score: 100, unit: "%", source_url: "https://example.org/benchmark" },
  { slug: "anli", name: "ANLI", max_score: 100, source_url: "javascript:alert(1)" },
] });
const local = [
  { id: "deepseek-ai/DeepSeek-4.1-Flash", name: "DeepSeek-4.1 Flash", kind: "chat", premium: true },
  { id: "deepseek-v4-1-pro", name: "DeepSeek V4.1 Pro", kind: "chat", premium: false },
  { id: "draw", name: "Draw", kind: "image", premium: false },
];

test("published metadata retains exact zero values, units, source provenance and missing values", () => {
  const { models } = parseBenchPage(makePage([makeRow(), makeRow("other", { avg_score: null, context_window: -1, pricing: { input: null, output: "0" }, release_date: "2026-02-31", scores: {} })]), definitions, 1);
  const [m, other] = models;
  assert.equal(m.score, 55.7);
  assert.equal(m.priceInput, 0);
  assert.equal(m.benchmarks[1].value, 0);
  assert.equal(m.benchmarks.length, 2);
  assert.equal(m.benchmarks[0].sourceUrl, "https://example.org/benchmark");
  assert.equal(m.benchmarks[0].unit, "%");
  assert.equal(m.benchmarks[1].sourceUrl, "https://benchgecko.ai/benchmark/anli");
  assert.equal(other.score, undefined);
  assert.equal(other.contextWindow, undefined);
  assert.equal(other.priceOutput, undefined);
  assert.equal(other.releaseDate, undefined);
  assert.throws(() => parseBenchPage(makePage([], 3), definitions, 1), /Unexpected/);
});

test("only locally selectable model IDs are emitted and only exact model versions/variants are compared", () => {
  const { models } = parseBenchPage(makePage([
    makeRow(), makeRow("deepseek-v4-1-flash-1017", { name: "DeepSeek V4.1 Flash 1017", avg_score: 67 }),
    makeRow("unlisted", { name: "Unlisted" }), makeRow("draw", { name: "Draw", model_type: "image-generation" }),
  ]), definitions, 1);
  const joined = joinBenchModels(local, models);
  assert.deepEqual(joined.map(m => m.id), local.map(m => m.id));
  assert.equal(joined[0].benchSlug, "deepseek-v4-1-flash");
  assert.equal(joined[0].contextWindow, 1048576);
  assert.equal(joined[0].premium, true);
  assert.equal(joined[1].score, undefined);
  assert.equal(joined[2].benchSlug, "draw");
  assert.equal(joined[2].priceOutput, undefined);
  assert.equal(joined[2].contextWindow, undefined);
});

test("conflicting exact names and ambiguous source entries do not pick a potentially wrong model", () => {
  const { models } = parseBenchPage(makePage([
    makeRow("a", { name: "Duplicate 7B" }), makeRow("b", { name: "Duplicate 7B" }),
    makeRow("c", { name: "Different model" }),
  ]), definitions, 1);
  assert.deepEqual(joinBenchModels([{ id: "no-exact-slug", name: "Duplicate 7B", kind: "chat", premium: false }], models)[0].benchmarks, []);
  assert.equal(joinBenchModels([{ id: "c", name: "a", kind: "chat", premium: false }], models)[0].benchSlug, undefined);
});

test("bounded fixed-origin transport tolerates definition outage and reports a partial catalog honestly", async () => {
  const urls = [];
  const result = await readBenchSnapshot(async (value, init) => {
    const url = new URL(value);
    urls.push(url.pathname + url.search);
    assert.equal(url.origin, "https://benchgecko.ai");
    assert.equal(init.redirect, "error");
    assert.equal(init.credentials, "omit");
    assert.deepEqual(init.headers, { accept: "application/json" });
    if (url.pathname.endsWith("benchmarks") || url.searchParams.get("page") === "2") return Response.json({ error: "offline" }, { status: 503 });
    return Response.json(makePage([makeRow()], 1, 2));
  });
  assert.equal(result.complete, false);
  assert.equal(result.models[0].benchSlug, "deepseek-v4-1-flash");
  assert.equal(result.models[0].benchmarks[0].name, "Gpqa Diamond");
  assert.deepEqual(urls.sort(), ["/api/v1/benchmarks", "/api/v1/models?limit=200&page=1", "/api/v1/models?limit=200&page=2"]);
});

test("cache deduplicates cold callers, serves last good result, backs off, and expires", async () => {
  const HOUR = 60 * 60_000;
  let stamp = 1_000;
  let calls = 0;
  const a = { models: [], complete: true, asOf: "2026-12-07" };
  const next = { models: [], complete: false };
  const cached = createBenchCache(async () => {
    calls++;
    if (calls === 1) return a;
    if (calls === 2) return next;
    throw new Error("offline");
  }, () => stamp);
  const [first, duplicate] = await Promise.all([cached(), cached()]);
  assert.equal(calls, 1);
  assert.deepEqual(first, duplicate);
  assert.equal(first.stale, false);
  stamp += 4 * HOUR;
  assert.equal((await cached()).stale, true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls, 2);
  assert.equal((await cached()).result.snapshot, a);
  assert.equal(calls, 2);
  stamp += 8 * 24 * HOUR;
  assert.deepEqual(await cached(), { result: undefined, stale: true });
  assert.equal(calls, 3);
});

test("chat can only peek a fresh exact upstream identity; no variant or fuzzy matching", async () => {
  const { models } = parseBenchPage(makePage([makeRow(), makeRow("draw", { model_type: "image-generation" })]), definitions, 1);
  const snapshot = { models, complete: true };
  assert.equal(readExactBenchContext("deepseek-ai/deepseek-v4.1-flash", snapshot), 1048576);
  assert.equal(readExactBenchContext("DeepSeek 4.1 Flash", snapshot), undefined);
  assert.equal(readExactBenchContext("deepseek-4.1-flash", snapshot), undefined);
  assert.equal(readExactBenchContext("deepseek-v4.1-flash:free", snapshot), undefined);
  assert.equal(readExactBenchContext("draw", snapshot), undefined);
  assert.equal(readExactBenchContext("deepseek-v4.1-flash", { ...snapshot, complete: false }), undefined);
  let calls = 0;
  let timestamp = 1_000;
  const cached = createBenchCache(async () => { calls++; return snapshot; }, () => timestamp);
  assert.equal(cached.peekFresh(), undefined);
  assert.equal(calls, 0);
  await cached();
  assert.equal(cached.peekFresh(), snapshot);
  timestamp += 4 * 60 * 60_000;
  assert.equal(cached.peekFresh(), undefined);
  assert.equal(calls, 1);
});

test("renamed Grok slots never borrow xAI catalog facts for ERNIE or DeepSeek", () => {
  const { models } = parseBenchPage(makePage([
    makeRow("grok-4-5", { name: "Grok 4.5", provider: "xAI" }),
    makeRow("grok-4-7", { name: "Grok 4.7", provider: "xAI" }),
    makeRow(),
  ]), definitions, 1);
  const [deepseek, ernie, grok] = joinBenchModels([
    { id: "grok-4.5", name: "DeepSeek-4.1 Flash", kind: "chat", premium: false },
    { id: "grok-4.7", name: "Ernie-5.5-flash", kind: "chat", premium: false },
    { id: "grok-4.7", name: "Grok 4.7", kind: "chat", premium: false },
  ], models);
  assert.equal(deepseek.benchSlug, "deepseek-v4-1-flash");
  assert.equal(deepseek.provider, "DeepSeek");
  assert.equal(ernie.provider, undefined);
  assert.equal(ernie.score, undefined);
  assert.equal(grok.provider, "xAI");
});
