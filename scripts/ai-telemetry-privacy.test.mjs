import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as crypto from "node:crypto";
import ts from "typescript";
import { PGlite } from "@electric-sql/pglite";

function load(path, require = () => ({})) {
  const exports = {};
  new Function("exports", "require", ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText)(exports, require);
  return exports;
}
const usage = load("src/lib/ai/provider-usage.ts");
const observer = load("src/lib/ai/provider-usage-observer.ts", () => usage);
const pricing = load("src/lib/ai/provider-pricing.ts");

test("only explicitly configured exact upstream prices can produce estimates", () => {
  const row = { id: "a", upstream: "one", inputUsdPerMillion: 2, outputUsdPerMillion: 4, cachedInputUsdPerMillion: 1 };
  const prices = pricing.configuredProviderPrices(JSON.stringify([row]));
  const tokens = { prompt_tokens: 500_000, completion_tokens: 250_000, cached_tokens: 200_000 };
  assert.equal(pricing.reportedProviderCost(prices, "a", "one", tokens), 1.8);
  assert.equal(pricing.reportedProviderCost(prices, "a", "two", tokens), undefined);
  assert.equal(pricing.reportedProviderCost(prices, "a", "one", { ...tokens, cached_tokens: undefined }), undefined);
  assert.equal(pricing.configuredProviderPrices(JSON.stringify([row, row])).size, 0);
  assert.equal(pricing.configuredProviderPrices(JSON.stringify([{ ...row, outputUsdPerMillion: "2" }])).size, 0);
});


test("recognizes compatible cache usage, keeps zero distinct from unknown, never counts cache twice", () => {
  assert.deepEqual(usage.parseProviderUsage({ input_tokens: 8, output_tokens: 1, input_tokens_details: { cached_tokens: 0 } }), {
    prompt_tokens: 8, completion_tokens: 1, total_tokens: 9, cached_tokens: 0,
  });
  assert.deepEqual(usage.parseProviderUsage({ prompt_tokens: 36, completion_tokens: 2, prompt_cache_hit_tokens: 29 }), {
    prompt_tokens: 36, completion_tokens: 2, total_tokens: 38, cached_tokens: 29,
  });
  assert.deepEqual(usage.parseProviderUsage({ prompt_tokens: 36, prompt_tokens_details: { cached_tokens: 39 } }), { prompt_tokens: 36 });
  assert.equal(usage.parseProviderUsage({ prompt_tokens: Infinity }), undefined);
  assert.equal(usage.headerLatencyUpperBound(0, [], 0.95), null);
  assert.equal(usage.headerLatencyUpperBound(10, [5, 6, 7, 8, 9], 0.5), 250);
  assert.equal(usage.headerLatencyUpperBound(10, [5, 6, 7, 8, 9], 0.95), ">30000");
});

test("observes JSON once and incremental SSE without changing the consumed bytes", async () => {
  let observed = [];
  const json = { choices: [{ message: { content: "don't store this" } }], usage: { prompt_tokens: 8, completion_tokens: 2, prompt_tokens_details: { cached_tokens: 3 } } };
  const streamedJson = observer.observeProviderUsage(Response.json(json), (data) => observed.push(data));
  assert.deepEqual(await streamedJson.json(), json);
  assert.deepEqual(observed, [{ prompt_tokens: 8, completion_tokens: 2, total_tokens: 10, cached_tokens: 3 }]);

  observed = [];
  const pieces = ["data: ", JSON.stringify({ choices: [{ delta: { content: "hello" } }] }), "\n\n",
    "data: " + "x".repeat(300_000), "\n\ndata: {", '"usage":{"prompt_tokens":9,"prompt_tokens_details":{"cached_tokens":4}}}', "\r\n\r\n",
    "data: {\"usage\":{\"prompt_tokens\":9,\"completion_tokens\":5}}\n\n", "data: [DONE]\n\n"];
  const enc = new TextEncoder();
  const response = new Response(new ReadableStream({
    start(controller) { pieces.forEach(piece => controller.enqueue(enc.encode(piece))); controller.close(); },
  }), { headers: { "content-type": "text/event-stream" } });
  const stream = observer.observeProviderUsage(response, (data) => observed.push(data));
  assert.equal(await stream.text(), pieces.join(""));
  assert.deepEqual(observed, [{ prompt_tokens: 9, completion_tokens: 5, total_tokens: 14, cached_tokens: 4 }]);
});

async function database(t) {
  const db = new PGlite();
  t.after(() => db.close());
  const sql = async (strings, ...values) =>
    (await db.query(strings.reduce((s, part, i) => s + (i ? "$" + i : "") + part, ""), values)).rows;
  return { db, getSql: async () => sql };
}

test("migration discards analytics excerpts and suppresses writes by prior builds", async (t) => {
  const { db } = await database(t);
  await db.exec('create table "user"(id text primary key); create table provider_usage_hourly(bucket timestamptz)');
  await db.exec(readFileSync("migrations/0008_attempts.sql", "utf8"));
  await db.exec("insert into chat_attempts(id,model,kind,mode,ok,note) values('old','test','builtin','chat',true,'old excerpt')");
  await db.exec(readFileSync("migrations/0078_ai_telemetry_privacy.sql", "utf8"));
  await db.exec("insert into chat_attempts(id,model,kind,mode,ok,note) values('new','test','builtin','chat',false,'new excerpt')");
  await db.exec("update chat_attempts set note='bad update' where id='old'");
  assert.deepEqual((await db.query("select id, note, ok from chat_attempts order by id")).rows, [
    { id: "new", note: "", ok: false }, { id: "old", note: "", ok: true },
  ]);
});

test("replicas share limit, maintain independent scopes, and renew expired window", async (t) => {
  const { db, getSql } = await database(t);
  await db.exec(readFileSync("migrations/0079_chat_rate_windows.sql", "utf8"));
  const loadReplica = () => load("src/lib/ai/chat-rate.server.ts", (id) => id === "node:crypto" ? crypto : { getSql }).checkChatRate;
  const a = loadReplica(), b = loadReplica();
  const key = "builtin:192.0.2.1";
  const statuses = await Promise.all(Array.from({ length: 12 }, (_, i) => (i % 2 ? a : b)(key, 4)));
  assert.equal(statuses.filter(x => x === 200).length, 4);
  assert.equal(statuses.filter(x => x === 429).length, 8);
  const [row] = (await db.query("select bucket, hits from chat_rate_windows")).rows;
  assert.match(row.bucket, /^[a-f0-9]{64}$/);
  assert.equal(Number(row.hits), 4);
  assert.equal(await a("image:" + key, 4), 200);
  await db.exec("update chat_rate_windows set expires_at = now() - interval '1 second'");
  assert.equal(await b(key, 4), 200);
  assert.equal(await a(key, 4), 200);
  assert.equal(await a(key, 4), 200);
  assert.equal(await b(key, 4), 200);
  assert.equal(await a(key, 4), 429);
});

test("missing rate storage returns an outage, never an unlimited bypass", async () => {
  const { checkChatRate } = load("src/lib/ai/chat-rate.server.ts", (id) => id === "node:crypto" ? crypto : {
    getSql: async () => { throw Error("fixture unavailable"); },
  });
  assert.equal(await checkChatRate("builtin:test", 24), 503);
});

test("a native streamed consumer can stop at [DONE] without losing or duplicating usage", async () => {
  let upstream;
  const response = new Response(new ReadableStream({ start(controller) { upstream = controller; } }),
    { headers: { "content-type": "text/event-stream" } });
  const samples = [];
  const stream = observer.observeProviderUsage(response, (x) => samples.push(x));
  const reader = stream.body.getReader();
  const enc = new TextEncoder();
  // Keep the upstream open after the sentinel to match long-lived provider HTTP.
  for (const chunk of ['data: {\r\ndata: "usage":{"prompt_tokens":7,"completion_tokens":1}}\r', "\n\r\ndata: [DONE]\r\n\r\n"]) {
    upstream.enqueue(enc.encode(chunk));
    await reader.read();
  }
  await reader.cancel();
  assert.deepEqual(samples, [{ prompt_tokens: 7, completion_tokens: 1, total_tokens: 8 }]);
});

test("rate uses actual output span and measured provider tokens, not header or usage events", async () => {
  const enc = new TextEncoder();
  const pieces = [
    { choices: [{ delta: { role: "assistant" } }] },
    { choices: [{ delta: { reasoning_content: "thinking" } }] },
    { choices: [{ delta: { content: "answer" } }] },
    { choices: [{ delta: {}, finish_reason: "stop" }] },
    { choices: [], usage: { completion_tokens: 50 } },
  ];
  const samples = [];
  const times = [20_000, 22_000];
  let upstream;
  const response = new Response(new ReadableStream({ start(controller) { upstream = controller; } }),
    { headers: { "content-type": "text/event-stream" } });
  const stream = observer.observeProviderUsage(response, (data, rate) => samples.push([data, rate]), () => times.shift());
  const reader = stream.body.getReader();
  for (const frame of [...pieces.map(JSON.stringify), "[DONE]"]) {
    const chunk = `data: ${frame}\n\n`;
    upstream.enqueue(enc.encode(chunk));
    assert.equal(new TextDecoder().decode((await reader.read()).value), chunk);
  }
  await reader.cancel();
  assert.deepEqual(samples, [[{ completion_tokens: 50 }, 25]]);
  assert.deepEqual(times, []);
  assert.equal(usage.generationTokensPerSecond(20, 100, 100), undefined);
  assert.equal(usage.generationTokensPerSecond(undefined, 100, 200), undefined);
});

test("classifies a terminal empty answer but not reasoning-only, filtered or tool frames", async () => {
  const events = [];
  const samples = [];
  async function read(frames) {
    const response = new Response(frames.map(x => `data: ${JSON.stringify(x)}\n\n`).join("") + "data: [DONE]\n\n",
      { headers: { "content-type": "text/event-stream" } });
    await observer.observeProviderUsage(response, (data, rate) => samples.push([data, rate]),
      undefined, code => events.push(code)).text();
  }
  await read([{ choices: [{ delta: {}, finish_reason: "stop" }] }]);
  await read([{ choices: [{ delta: { reasoning_content: "reasoning-only" }, finish_reason: "stop" }] }, { usage: { completion_tokens: 40 } }]);
  await read([{ choices: [{ delta: {}, finish_reason: "content_filter" }] }]);
  await read([{ choices: [{ delta: { tool_calls: [{ function: { name: "named" } }] }, finish_reason: "tool_calls" }] }]);
  assert.deepEqual(events, ["empty"]);
  assert.deepEqual(samples, [[{ completion_tokens: 40 }, undefined]]);
});
