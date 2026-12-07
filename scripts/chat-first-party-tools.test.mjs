import assert from "node:assert/strict";
import { test } from "node:test";
import { chatIntent, defaultRequestedImageModel, firstPartyAction } from "../src/lib/ai/chat-intent.ts";

const photo = "Привет найди мне фотку самого уродливого животного";

test("the two shared GLM requests route to different tools without model markup", () => {
  assert.deepEqual(firstPartyAction(photo), { tool: "send_web_image", query: "самого уродливого животного" });
  assert.deepEqual(firstPartyAction("Давай сгеним фотку", photo), {
    tool: "generate_image", prompt: "фотку: самого уродливого животного",
  });
  const next = chatIntent("Давай сгеним фотку", photo);
  assert.equal(next.webImage, false);
  assert.equal(next.web, false);
  assert.equal(next.image, true);
});

test("an explicit public lookup is bounded and distinguishes local work", () => {
  assert.deepEqual(firstPartyAction("Привет, найди мне актуальные цены на SSD"), { tool: "web_search", query: "актуальные цены на SSD" });
  assert.deepEqual(firstPartyAction("Please search the web for current SSD prices"), { tool: "web_search", query: "current SSD prices" });
  assert.equal(firstPartyAction("Найди ошибку в коде"), null);
  assert.equal(firstPartyAction("Найди в моих файлах отчёт"), null);
  assert.equal(firstPartyAction("Напиши скрипт, который найдёт фото"), null);
  assert.equal(firstPartyAction("Нарисуй диаграмму в Mermaid"), null);
  assert.equal(firstPartyAction("Давай", photo), null);
  assert.equal(firstPartyAction("Как сгенерировать фотку?"), null);
  assert.equal(firstPartyAction("Привет, не генерируй картинку"), null);
});

test("follow-up never sends previous credentials or URLs to an image generator", () => {
  assert.deepEqual(firstPartyAction("Сгеним фотку", "Найди фото https://host.test/thumb?token=secret"), { tool: "generate_image", prompt: "" });
  assert.deepEqual(firstPartyAction("Сгенерируй картинку", "Найди фото с API-ключом"), { tool: "generate_image", prompt: "" });
  assert.equal(firstPartyAction("Найди токен для проекта"), null);
});

test("use configured or first published image model, never silently substitute unknown explicit choice", () => {
  const models = [{ name: "one", displayName: "Image One" }, { name: "two", displayName: "Image Two" }];
  assert.equal(defaultRequestedImageModel("Нарисуй картинку кота", models, "two"), "two");
  assert.equal(defaultRequestedImageModel("Нарисуй картинку кота", models, "retired"), "one");
  assert.equal(defaultRequestedImageModel("Нарисуй картинку на модели Image Two", models, "one"), "two");
  assert.equal(defaultRequestedImageModel("Нарисуй картинку на модели Unknown", models, "one"), null);
  assert.equal(defaultRequestedImageModel("Нарисуй кота", [], "one"), null);
});

import { readFileSync } from "node:fs";
import ts from "typescript";

function loadFixture(path, mocks = {}) {
  const js = ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", js)(id => mocks[id] ?? {}, mod, mod.exports);
  return mod.exports;
}

test("real chat handler uses photo and generator without asking a weak text provider", async () => {
  const calls = [];
  const publicResult = { title: "Fixture", url: "https://example.test/photo", snippet: "fixture" };
  let diskIndex = 0;
  const sql = async (query) => String(query[0]).includes("from image_models")
    ? [{ name: "fixture-image", api_key: "local-fixture-not-a-real-key", base_url: "https://image.example.test/v1" }] : [];
  const chat = loadFixture("src/lib/ai/proxy.server.ts", {
    "@/lib/ai/chat-intent": loadFixture("src/lib/ai/chat-intent.ts"),
    "@/lib/stickers": loadFixture("src/lib/stickers.ts"),
    "@/lib/ai/question-like": loadFixture("src/lib/ai/question-like.ts"),
    "@/lib/ai/reasoning": loadFixture("src/lib/ai/reasoning.ts"),
    "@/lib/ai/model-reaction-stream": { modelReactionStream: stream => stream },
    "@/lib/ai/model-profile": { modelProfile: () => ({ tools: "plain", core: "lite" }) },
    "@/lib/ai/agent-prompt": { buildSystemPrompt: () => ({ text: "fixture prompt" }) },
    "@/lib/ai/agent-context": { agentTaskIndex: () => 1 },
    "@/lib/ai/chat-context": { fitChatContext: () => true, resolveChatTokenBudget: () => ({ contextWindow: 32_000, outputTokens: 2_048 }) },
    "@/lib/ai/agent-loop": { runAgentLoop: async () => { calls.push(["text"]); return { text: "У меня нет доступа к поиску", reason: "", reactionReady: false }; } },
    "@/lib/ai/agent-web": { createWebTools: () => ({ tools: [], invoke() {} }) },
    "@/lib/ai/web-image": {
      webImageTool: { function: { name: "send_web_image" } },
      createWebImageAttachment: ({ attach }) => async (_tool, args) => {
        calls.push(["photo", args.query]);
        await attach({ dataUrl: "data:image/png;base64,aaaa", source: publicResult });
        return '{"attached":true}';
      },
    },
    "@/lib/ai/search-engine": { isSearchEngine: value => value === "duck" },
    "@/lib/ai/search.server": {
      searchWeb: async query => {
        calls.push(["search", query]);
        return { sources: [publicResult], summary: { status: "ok", query, attempts: [] } };
      },
      formatSearch: () => "fixture",
    },
    "@/lib/ai/provider-router": { createProviderRouter: () => ({ send: () => assert.fail("no text-provider call") }) },
    "@/lib/ai/chat-rate.server": { checkChatRate: async () => 200 },
    "@/lib/ai/scenario-prompt.server": { readScenarioFlag: () => false },
    "@/lib/ai/memory": { isAboutUser: () => false, memoryNote: () => "" },
    "@/lib/ai/mcp-settings.server": { loadAccountMcp: async () => [] },
    "@/lib/auth/verify.server": { getSessionUser: async () => ({ id: "fixture-user" }) },
    "@/lib/mirror-identity.server": { clientAddress: () => "fixture", mirrorContext: { getStore: () => undefined } },
    "@/lib/ai/api-error": { readApiFailure: () => "" },
    "@/lib/ai/guest.server": { withGuestCookie: response => response },
    "@/lib/social/admin": { listImageModels: async () => [{ name: "fixture-image", displayName: "Fixture Image" }] },
    "@/lib/social/limits": { enforceDailyLimit: async () => ({ blocked: false }) },
    "@/lib/db": { getSql: async () => sql },
    "@/lib/social/disk": {
      assertDiskRoom: async () => "",
      storeDiskImage: async () => "/api/disk/fixture-" + ++diskIndex,
    },
    "@/lib/security/net-guard": {
      isBlockedHost: () => false,
      publicFetch: async (url, init) => {
        assert.equal(url, "https://image.example.test/v1/images/generations");
        calls.push(["draw", JSON.parse(init.body).prompt]);
        return Response.json({ data: [{ b64_json: "a".repeat(160) }] });
      },
    },
    "@vercel/functions": { waitUntil() {} },
  });
  const run = async (texts, agent) => {
    const res = await chat.handleChat(new Request("http://localhost/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json", "x-vvvion-lang": "ru" },
      body: JSON.stringify({
        kind: "custom", model: "fixture-weak", baseUrl: "https://text.example.test/v1",
        apiKey: "local-fake-text-key", reasoning: false, agent,
        messages: texts.map(content => ({ role: "user", content })),
      }),
    }));
    const raw = await res.text();
    assert.equal(res.status, 200, raw);
    return raw;
  };
  const enabled = { web: true, image: true, autonomy: "auto" };
  const a = await run([photo], enabled);
  assert.match(a, /event: image/);
  assert.match(a, /fixture-1/);
  assert.match(a, /example\.test\/photo/);
  const b = await run([photo, "Давай сгеним фотку"], enabled);
  assert.match(b, /event: image/);
  assert.match(b, /fixture-2/);
  assert.deepEqual(calls, [["photo", "самого уродливого животного"], ["draw", "фотку: самого уродливого животного"]]);
  assert.match(await run([photo], { ...enabled, web: false }), /Поиск в интернете/);
  assert.match(await run([photo, "Давай сгеним фотку"], { ...enabled, image: false }), /Рисовать картинки/);
  assert.equal(calls.length, 2, "settings-off replies never call an external provider");
  const searched = await run(["Привет, найди актуальные цены на SSD"], enabled);
  assert.match(searched, /event: sources/);
  assert.match(searched, /Поиск выполнен/);
  assert.doesNotMatch(searched, /нет доступа/);
  assert.deepEqual(calls.slice(-2), [["search", "актуальные цены на SSD"], ["text"]]);
});
