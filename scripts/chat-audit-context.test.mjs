import test from "node:test";
import assert from "node:assert/strict";
import { readSemanticPlan, selectPlannedConnections } from "../src/lib/ai/semantic-plan.ts";
import { approxTextTokens, chatContextWindow, fitChatContext, rejectsContextLength, resolveChatTokenBudget, verifiedRouteCaps } from "../src/lib/ai/chat-context.ts";

test("the action validator fails closed on malformed responses and leaves plain answers alone", () => {
  assert.equal(readSemanticPlan("Я уже всё сделал!", "Объясни, что такое искусство").lane, "reply");
  assert.equal(readSemanticPlan(JSON.stringify({ lane: "reply" }), "Как дела?").lane, "reply");
  assert.equal(readSemanticPlan(JSON.stringify({ lane: "arbitrary_tool" }), "План").lane, "reply");
});
test("context retains system and latest question and prunes whole old turns", () => {
  const sys = { role: "system", content: "Safe defaults." };
  const last = { role: "user", content: "Новый вопрос" };
  const turns = [sys, { role: "user", content: "вопрос ".repeat(10_000) }, { role: "assistant", content: "an old answer" }, last];
  assert.equal(fitChatContext(turns, 8192, 2_048, [{ name:"calendar" }]), true);
  assert.deepEqual(turns, [sys, last]);
  assert.equal(chatContextWindow("gpt-3.5-turbo", true), 8192);
});
test("text fitting is Unicode safe, protects media and fails closed when it cannot fit", () => {
  const turns = [{ role:"user", content:"🚀".repeat(1_000) }];
  assert.equal(fitChatContext(turns, 1024, 256), true);
  assert.match(turns[0].content, /сокращён/);
  assert.doesNotMatch(turns[0].content, /[\uD800-\uDFFF]/u);
  assert.ok(approxTextTokens(turns[0].content) <= 500);
  const image = [{ role:"user", content:[{ type:"image_url", image_url:{ url:"data:image/png;base64,fixture" } }] }];
  assert.equal(fitChatContext(image, 1024, 256), false);
  assert.equal(fitChatContext(image, 8192, 256), true);
});
test("image defaults require a catalog model and do not override an explicit ambiguous or missing choice", async () => {
  const { requestedImageModel } = await import("../src/lib/ai/chat-intent.ts");
  const catalog = [{ name: "canvas-fast", displayName: "Canvas Fast" }, { name: "canvas-pro", displayName: "Canvas Pro" }];
  assert.equal(requestedImageModel("Нарисуй кота", catalog, "canvas-fast"), "canvas-fast");
  assert.equal(requestedImageModel("Canvas Pro", catalog, "canvas-fast"), "canvas-pro");
  assert.equal(requestedImageModel("Нарисуй кота через модель Canvas Pro", catalog, "canvas-fast"), "canvas-pro");
  assert.equal(requestedImageModel("Выбираю несуществующую", catalog, "canvas-fast"), null);
  assert.equal(requestedImageModel("Нарисуй кота", catalog, "not-in-catalog"), null);
});

test("MCP capability is narrowed to the plan and existing account approval", () => {
  const docs = { mode: "auto", label: "Example Docs" };
  const weather = { mode: "always", label: "Weather MCP" };
  const decode = (lane, target, user) => readSemanticPlan(JSON.stringify({ lane, brief: "local task", target }), user);
  assert.deepEqual(selectPlannedConnections([docs, weather], decode("web", "Example Docs", "Погода в Алматы"), "Погода в Алматы"), []);
  assert.deepEqual(selectPlannedConnections([docs, weather], decode("mcp", "Example Docs", "Открой каталог"), "Открой каталог"), []);
  assert.deepEqual(selectPlannedConnections([docs, weather], decode("mcp", "Example Docs", "Открой Example Docs"), "Открой Example Docs"), [docs]);
  assert.deepEqual(selectPlannedConnections([docs, weather], decode("mcp", "Weather MCP", "Сколько градусов в Алматы?"), "Сколько градусов в Алматы?"), [weather]);
});
test("verified endpoint/model limits win and cached exact specs may only lower conservative fallbacks", () => {
  const routeA = { url: "https://first.example/v1/chat/completions", model: "vendor/model-1" };
  const routeB = { url: "https://second.example/v1/chat/completions", model: "vendor/model-2" };
  const config = { [routeA.url]: { [routeA.model]: { context: 96_000, maxOutput: 20_000 } } };
  const verified = (url, id) => verifiedRouteCaps(config, url, id);
  const cachedCalls = [];
  const cached = id => { cachedCalls.push(id); return id === routeB.model ? 12_000 : 512_000; };
  assert.deepEqual(resolveChatTokenBudget("nice-name", [routeA, routeB], false, 16_000, () => 8_192, verified, cached),
    { contextWindow: 12_000, outputTokens: 3_000 });
  assert.deepEqual(cachedCalls, [routeB.model]);
  assert.deepEqual(resolveChatTokenBudget("nice-name", [routeA], false, 16_000, () => 8_192, verified, cached),
    { contextWindow: 96_000, outputTokens: 16_000 });
  assert.deepEqual(resolveChatTokenBudget("nice-name", [routeA], false, 16_000, () => 8_192, undefined, cached),
    { contextWindow: 32_768, outputTokens: 8_192 });
  assert.deepEqual(verifiedRouteCaps(config, routeB.url, routeA.model), {});
  assert.deepEqual(verifiedRouteCaps({ [routeA.url]: { [routeA.model]: { context: "64000", maxOutput: -1 } } }, routeA.url, routeA.model), {});
});

test("positive provider context rejection is not a compatibility retry", () => {
  assert.equal(rejectsContextLength(400, JSON.stringify({ error: {
    code: "context_length_exceeded", message: "max_tokens plus the prompt exceed the maximum context length",
  } })), true);
  assert.equal(rejectsContextLength(422, "prompt is too long: 200000 tokens > 131072"), true);
  assert.equal(rejectsContextLength(400, "Unsupported parameter: max_tokens. Use max_completion_tokens instead."), false);
  assert.equal(rejectsContextLength(400, "max_tokens must be less than 8192"), false);
  assert.equal(rejectsContextLength(429, "maximum context length"), false);
});
