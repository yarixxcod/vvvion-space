import test from "node:test";
import assert from "node:assert/strict";
import { chatIntent, matchesMcpIntent } from "../src/lib/ai/chat-intent.ts";
import { approxTextTokens, chatContextWindow, fitChatContext, rejectsContextLength, resolveChatTokenBudget, verifiedRouteCaps } from "../src/lib/ai/chat-context.ts";

test("small talk doesn't load calendar, memory, web or image tool packages", () => {
  for (const text of ["Привет, как дела?", "Меня зовут Алекс? What is the weather?", "Qwen модели"]) {
    if (text.startsWith("Меня")) {
      assert.equal(chatIntent(text).memory, true);
      assert.equal(chatIntent(text).web, true);
    } else {
      assert.deepEqual(chatIntent(text), { calendar: false, web: false, webImage: false, image: false, files: false, memory: false });
    }
  }
});
test("explicit intent and short follow-on requests enable just the relevant packages", () => {
  assert.equal(chatIntent("кездесу қос").calendar, true);
  assert.equal(chatIntent("Подтверждаю", "перенеси встречу").calendar, true);
  assert.equal(chatIntent("Спасибо", "перенеси встречу").calendar, false);
  assert.equal(chatIntent("Найди фото кота").webImage, true);
  assert.equal(chatIntent("Найди фото кота").image, false);
  assert.equal(chatIntent("Выбираю вторую", "нарисуй кота").image, true);
  assert.equal(matchesMcpIntent("Открой GitHub Projects", ["GitHub Projects"]), true);
  assert.equal(matchesMcpIntent("Скажи что такое GitHub", ["Hub"]), false);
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

test("everyday web, existing-image and image-generation requests route without a manual search toggle", () => {
  for (const prompt of [
    "Поищи мне таблетки в Алматы", "Можешь, пожалуйста, найти где купить этот препарат?",
    "Can you find me pharmacies in Warsaw?", "Қайдан сатып аламын?", "Где купить этот адаптер?",
  ]) {
    assert.equal(chatIntent(prompt).web, true, prompt);
    assert.equal(chatIntent(prompt).image, false, prompt);
  }
  for (const prompt of ["Найди ошибку в коде", "Найди мне максимум функции", "Найди мой файл на Диске"]) {
    assert.equal(chatIntent(prompt).web, false, prompt);
  }
  assert.equal(chatIntent("Найди и прикрепи мем про сон").webImage, true);
  assert.equal(chatIntent("Скачай фото кота и кинь сюда").webImage, true);
  assert.equal(chatIntent("Сгенерируй обложку альбома").image, true);
  assert.equal(chatIntent("Create a banner for a photo exhibition").image, true);
});

test("approved MCP remains selectable without suppressing unrelated public search", async () => {
  const { chooseChatMcp } = await import("../src/lib/ai/chat-intent.ts");
  const docs = { mode: "auto", url: "https://docs.example.com/mcp", label: "Example Docs", enabledTools: ["find_document"] };
  const weather = { mode: "always", url: "https://weather.example.com/mcp", label: "Weather MCP", enabledTools: ["conditions"] };
  assert.deepEqual(chooseChatMcp([docs, weather], "Поищи мне таблетки", true), []);
  assert.deepEqual(chooseChatMcp([docs, weather], "Найди тему в Example Docs", true), [docs]);
  assert.deepEqual(chooseChatMcp([docs, weather], "Вызови find_document для статьи", false), [docs]);
  assert.deepEqual(chooseChatMcp([docs, weather], "Сколько градусов в Алматы?", false), [weather]);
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
