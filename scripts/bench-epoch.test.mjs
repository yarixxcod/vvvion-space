import test from "node:test";
import assert from "node:assert/strict";
import { createEpochCache, joinEpoch, parseEpochEci, parseEpochModels } from "../src/lib/ai/epoch-data.ts";

const models = '\ufeff"Model",Organization,"Publication date",Parameters,Notes\r\n' +
  '"Expert Pro","Dev,""Special""",2026-03-02,6.3E+9,"first\nsecond"\r\n' +
  'Expert Flash,Other,2026-03-10,,wrong\r\n';
const eci = 'Model,Display name,model_versions,eci,eci_ci_low,eci_ci_high\n' +
  'Expert Pro,Expert Pro,,155.73,153,158\n' +
  'Expert Flash,Expert Flash,aggregated,167,160,170\n';
const item = { id: "expert-pro", name: "Expert Pro", kind: "chat", premium: false, benchSlug: "expert-pro",
  score: 89, releaseDate: "2026-03-01", benchmarks: [] };

test("Epoch exact names keep source facts and ECI separate without changing BenchGecko", () => {
  const result = joinEpoch(item, parseEpochModels(models), parseEpochEci(eci));
  assert.deepEqual(result.epoch, { organization: 'Dev,"Special"', publicationDate: "2026-03-02", parameters: 6.3e9, eci: 155.73, eciLow: 153, eciHigh: 158 });
  assert.equal(result.score, 89);
  assert.equal(result.releaseDate, "2026-03-01");
  assert.equal(joinEpoch({ ...item, id: "expert-pro", name: "Expert Flash" }, parseEpochModels(models), parseEpochEci(eci)).epoch?.organization, undefined);
  assert.equal(joinEpoch({ ...item, id: "expert-flash-2", name: "Expert Flash 2", benchSlug: undefined }, parseEpochModels(models), parseEpochEci(eci)).epoch, undefined);
  assert.equal(parseEpochEci(eci).has("expert-flash"), false);
  assert.equal(joinEpoch({ ...item, kind: "image" }, undefined, parseEpochEci(eci)).epoch, undefined);
});

test("Epoch sources fail independently and retain cached data after failed revalidation", async () => {
  let stamp = 0;
  const calls = [];
  const cache = createEpochCache(async (url, init) => {
    calls.push({ url, init });
    if (url.endsWith("eci_scores.csv") || stamp > 0) return new Response("Unavailable", { status: 503 });
    return new Response(models, { headers: { "Content-Type": "text/csv", ETag: '"cached"' } });
  }, () => stamp);
  const [first, same] = await Promise.all([cache(), cache()]);
  assert.equal(first.facts.get("expert-pro").organization, 'Dev,"Special"');
  assert.equal(first.scores, undefined);
  assert.equal(first.facts, same.facts);
  assert.equal(calls.length, 2, "simultaneous consumers share the bounded fetches");
  assert.equal(calls[0].init.credentials, "omit");
  assert.equal(calls[0].init.redirect, "error");
  stamp += 13 * 60 * 60_000;
  assert.equal((await cache()).facts, first.facts);
  assert.equal(calls.filter(c => c.url.endsWith("all_ai_models.csv"))[1].init.headers["If-None-Match"], '"cached"');
  assert.equal((await cache()).facts, first.facts);
});

test("ambiguous and invalid data do not create a false match", () => {
  const dup = models + 'Expert-Pro,Different,2026-03-02,200,third\r\n';
  assert.equal(joinEpoch(item, parseEpochModels(dup)).epoch, undefined);
  assert.throws(() => parseEpochModels('Model,Organization,"Publication date",Parameters\n"unterminated'));
  assert.throws(() => parseEpochEci('Wrong,cols\n1,2'));
});
