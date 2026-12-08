import assert from "node:assert/strict";
import { test } from "node:test";
import { collectResearchReport, needsPublicEvidence, searchWithFallback } from "../src/lib/ai/research-report.ts";

function searchResult(engine, sites = [], status = sites.length ? "found" : "unavailable") {
  return {
    sources: sites.map((name, i) => ({ title: name, url: `https://${name}/${i}`, snippet: "Непроверенные 999 ₸" })),
    summary: { query: "test", requested: engine, used: sites.length ? [engine] : [], status, durationMs: 2,
      attempts: [{ engine, status: sites.length ? "ok" : "blocked", count: sites.length, ms: 2 }] },
  };
}

test("compound price tasks are recognized and ordinary Disk notes need no web research", () => {
  assert.equal(needsPublicEvidence("Выпиши мне на диск все препараты от задолженности носа которые можно купить в Алматы и цены к ним"), true);
  assert.equal(needsPublicEvidence("Теперь это отдельным файлом"), false);
});

test("backup search keeps the original selection and records the actual engine", async () => {
  const calls = [];
  const search = async (_query, engine) => {
    calls.push(engine);
    return searchResult(engine, engine === "tinyfish" ? ["example.test"] : []);
  };
  const signal = new AbortController().signal;
  assert.equal((await searchWithFallback(search, "test", "duck", signal, false)).sources.length, 0);
  assert.deepEqual(calls, ["duck"]);
  calls.length = 0;
  const result = await searchWithFallback(search, "test", "duck", signal, true);
  assert.deepEqual(calls, ["duck", "tinyfish"]);
  assert.equal(result.summary.requested, "duck");
  assert.deepEqual(result.summary.used, ["tinyfish"]);
  assert.deepEqual(result.summary.attempts.map(({ engine }) => engine), ["duck", "tinyfish"]);
});

test("research tries other hosts and stores only quotes from opened source pages", async () => {
  const reads = [];
  const steps = [];
  const result = await collectResearchReport({
    query: "цены на товар в Алматы",
    engine: "duck", fallback: false, priceTask: true,
    signal: new AbortController().signal,
    search: async (_query, engine) => searchResult(engine, ["failed.test", "failed.test", "ok.test", "other.test"]),
    open: async url => {
      reads.push(new URL(url).hostname);
      if (url.includes("failed.test")) return { error: "403" };
      return { text: url.includes("other.test") ? "Есть каталог, но без цен." : "Каталог в Алматы. Товар A стоит 780 ₸ в упаковке." };
    },
    progress: step => steps.push(step),
  });
  assert.deepEqual(reads.slice(0, 3), ["failed.test", "ok.test", "other.test"]);
  assert.match(result.markdown, /780 ₸/);
  assert.match(result.markdown, /https:\/\/ok\.test\/2/);
  assert.doesNotMatch(result.markdown, /999|failed\.test|other\.test/);
  assert.equal(result.sources.length, 1);
  assert.ok(steps.some(step => step.status === "error" && step.detail === "failed.test"));
});

test("a search snippet alone cannot produce a price report", async () => {
  const result = await collectResearchReport({
    query: "цены на товар в Алматы",
    engine: "duck", fallback: false, priceTask: true,
    signal: new AbortController().signal,
    search: async (_query, engine) => searchResult(engine, ["example.test"]),
    open: async () => ({ text: "Страница открыта. На ней нет ни одной цены." }),
    progress: () => {},
  });
  assert.equal(result.markdown, "");
  assert.deepEqual(result.sources, []);
});
