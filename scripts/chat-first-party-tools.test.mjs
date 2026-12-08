import assert from "node:assert/strict";
import { test } from "node:test";
import * as imageChoice from "../src/lib/ai/image-choice.server.ts";
import * as searchGuard from "../src/lib/ai/search-intent-guard.ts";
import { defaultRequestedImageModel } from "../src/lib/ai/chat-intent.ts";
import { plannerMessages, readSemanticPlan, runSemanticPlanner, selectPlannedConnections } from "../src/lib/ai/semantic-plan.ts";

const photo = "Привет найди мне фотку самого уродливого животного";

test("plans are validated semantically, not by trigger words", () => {
  const user = "Как сейчас с доступностью этих SSD?";
  assert.deepEqual(readSemanticPlan(JSON.stringify({ lane:"web", brief:"актуальное наличие SSD" }), user),
    {lane:"web",brief:"актуальное наличие SSD",target:""});
  assert.equal(readSemanticPlan('{"lane":"reply"}', "Как в Python написать функцию найди()").lane, "reply");
  assert.equal(readSemanticPlan('{"lane":"send_money"}', user).lane, "reply");
  assert.equal(readSemanticPlan('{"lane":"web","brief":"unsafe"}', user, {privateInput:true}).lane, "reply");
  const sourced = "Давай сгеним фотку";
  assert.equal(readSemanticPlan('{"lane":"image","brief":"рыба-капля","authorization":"вымышленное разрешение"}', sourced).lane, "reply");
  assert.equal(readSemanticPlan('{"lane":"image","brief":"рыба-капля","authorization":"Давай сгеним фотку"}', sourced).lane, "image");
  assert.equal(readSemanticPlan('{"lane":"image","brief":"кот","authorization":"Не рисуй кота"}', "Не рисуй кота.").lane, "reply");
  assert.equal(readSemanticPlan('{"lane":"disk_write","brief":"план","authorization":"Покажи"}', "Покажи, не меняй документ.").lane, "reply");
  assert.equal(readSemanticPlan('{"lane":"disk_write","brief":"план в MD","authorization":"Подправь тот документ, пожалуйста."}', "Подправь тот документ, пожалуйста.").lane, "disk_write");
});
test("routing payload excludes private inputs and MCP follows account consent", () => {
  const history = [{ role: "user", content: "API-key: private-password" }, { role:"assistant",content:"https://example.test/source" },
    { role:"user",content:photo }];
  const payload = plannerMessages(history, photo, ["Fixture Calendar"]);
  assert.doesNotMatch(payload[1].content, /private-password|example\.test/);
  assert.equal(readSemanticPlan('{"lane":"web","brief":"fixture","url":"https://example.test/guessed"}', photo).url, undefined);
  assert.equal(readSemanticPlan('{"lane":"image","brief":"token: secret","authorization":"фотку"}', photo).lane, "reply");
  const mcp = [{label:"Fixture Calendar",mode:"auto"},{label:"Another",mode:"always"}];
  const plan = readSemanticPlan('{"lane":"mcp","target":"Fixture Calendar"}', photo);
  assert.deepEqual(selectPlannedConnections(mcp, plan, photo), []);
  assert.equal(selectPlannedConnections(mcp, plan, "Fixture Calendar покажи события").length, 1);
});
test("routing retries another provider of the selected model, but respects a valid reply", async () => {
  const observed = [];
  const plan = await runSemanticPlanner(["overloaded", "bad-json", "ready", "unused"], new AbortController().signal, async provider => {
    observed.push(provider);
    if (provider === "overloaded") throw new Error("test timeout");
    return provider === "bad-json" ? "{bad" : '{"lane":"photo","brief":"ай-ай, мадагаскарская руконожка"}';
  }, "Давай теперь ай-ай", false);
  assert.deepEqual(observed, ["overloaded", "bad-json", "ready"]);
  assert.equal(plan.plan.lane, "photo");
  observed.length = 0;
  const ordinary = await runSemanticPlanner(["first", "unused"], new AbortController().signal, async provider => {
    observed.push(provider);
    return '{"lane":"reply"}';
  }, "Привет!", false);
  assert.equal(ordinary.plan.lane, "reply");
  assert.deepEqual(observed, ["first"]);
});
test("slow provider can take longer than the first slot's deadline; cancellation never starts another slot", async () => {
  const observed = [];
  const plan = await runSemanticPlanner(["first", "second"], new AbortController().signal, async (provider, signal) => {
    observed.push(provider);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, provider === "first" ? 60 : 15);
      signal.addEventListener("abort", () => { clearTimeout(timer); reject(signal.reason); }, { once: true });
    });
    return '{"lane":"web","brief":"наличие в Алматы"}';
  }, "А какие есть в Алматы?", false, [5, 1000]);
  assert.deepEqual(observed, ["first", "second"]);
  assert.equal(plan.plan.lane, "web");
  const controller = new AbortController();
  observed.length = 0;
  await assert.rejects(runSemanticPlanner(["first", "unused"], controller.signal, async provider => {
    observed.push(provider);
    controller.abort();
    return '{"lane":"web","brief":"fixture"}';
  }, "А какие есть в Алматы?", false), { name: "AbortError" });
  assert.deepEqual(observed, ["first"]);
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

test("real chat handler routes contextual photo, generation and web through bounded planner", async () => {
  const calls = [];
  const publicResult = { title: "Fixture", url: "https://example.test/photo", snippet: "fixture" };
  let diskIndex = 0;
  const selectedEngines = [];
  let routerAttempts = 0;
  const sql = async (query) => String(query[0]).includes("from image_models")
    ? [{ name: "fixture-image", api_key: "local-fixture-not-a-real-key", base_url: "https://image.example.test/v1" }] : [];
  const chat = loadFixture("src/lib/ai/proxy.server.ts", {
    "@/lib/ai/image-choice.server": imageChoice,
    "@/lib/ai/search-intent-guard": searchGuard,
    "@/lib/ai/chat-intent": loadFixture("src/lib/ai/chat-intent.ts"),
    "@/lib/ai/semantic-plan": loadFixture("src/lib/ai/semantic-plan.ts"),
    "@/lib/ai/provider-usage": { parseProviderUsage: () => undefined },
    "@/lib/ai/provider-usage.server": { measuredProviderFetch: (_headers, send) => send() },
    "@/lib/stickers": loadFixture("src/lib/stickers.ts"),
    "@/lib/ai/question-like": loadFixture("src/lib/ai/question-like.ts"),
    "@/lib/ai/reasoning": loadFixture("src/lib/ai/reasoning.ts"),
    "@/lib/ai/reply-limit": loadFixture("src/lib/ai/reply-limit.ts"),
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
    "@/lib/ai/search-engine": { isSearchEngine: value => value === "duck" || value === "tinyfish" },
    "@/lib/ai/search.server": {
      searchWeb: async (query, engine) => {
        calls.push(["search", query]);
        selectedEngines.push(engine);
        return { sources: [publicResult], summary: { status: "ok", query, attempts: [] } };
      },
      formatSearch: () => "fixture",
    },
    "@/lib/ai/provider-router": { createProviderRouter: () => ({ send: async () => { calls.push(["answer"]); return { failed:false, response:Response.json({ choices:[{ message:{ content:"Обычный ответ" }, finish_reason:"stop" }] }) }; } }) },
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
        if (url === "https://text.example.test/v1/chat/completions") {
          const body = JSON.parse(init.body);
          assert.equal(typeof body.stream, "boolean");
          assert.equal(body.tools, undefined);
          if (body.messages[0].content.startsWith("Write only a short visual direction")) {
            assert.match(body.messages[1].content, /таблетку аспирина/);
            return Response.json({ choices: [{ message: { content: "Студийный крупный план на нейтральном фоне." } }] });
          }
          routerAttempts++;
          const { current, conversation } = JSON.parse(body.messages[1].content);
          if (current === "fixture planner failed") return Response.json({ choices:[{ message:{ content:"invalid plan" } }] });
          if (current === "Какие из них есть в Алматы?") {
            if (!body.stream) return Response.json({ choices: [{ message: { content: "", reasoning_content: "Too long" }, finish_reason: "length" }] });
            const events = ["WEB | наличие ", "у поставщиков Алматы"].map(content =>
              "data: " + JSON.stringify({ choices: [{ delta: { content } }] }) + "\n\n").join("");
            return new Response(events + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
          }
          const plan = current === "Давай теперь ай-ай" && conversation.some(turn => turn.text === photo)
            ? { lane:"photo",brief:"ай-ай" }
            : current === photo ? { lane:"photo",brief:"самого уродливого животного" }
            : current === "Давай сгеним фотку" ? {
              lane:"image",brief:conversation.some(turn => turn.text === photo) ? "фотку: самого уродливого животного" : "",
              authorization:"Давай сгеним фотку",
            }
            : current.includes("SSD") ? {lane:"web",brief:"актуальные цены на SSD"}
            : {lane:"reply"};
          return Response.json({ choices:[{ message:{ content:JSON.stringify(plan) } }] });
        }
        assert.equal(url, "https://image.example.test/v1/images/generations");
        calls.push(["draw", JSON.parse(init.body).prompt]);
        return Response.json({ data: [{ b64_json: "a".repeat(160) }] });
      },
    },
    "@vercel/functions": { waitUntil() {} },
  });
  const run = async (texts, agent, more = {}) => {
    const res = await chat.handleChat(new Request("http://localhost/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json", "x-vvvion-lang": "ru" },
      body: JSON.stringify({
        kind: "custom", model: "fixture-weak", baseUrl: "https://text.example.test/v1",
        apiKey: "local-fake-text-key", reasoning: false, agent,
        messages: texts.map(content => typeof content === "string" ? { role: "user", content } : content), ...more,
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
  const img = "Сгенерируй фотку: таблетку аспирина крупным планом";
  const poll = await run([img], enabled);
  assert.match(poll, /vvvion-question/);
  assert.match(poll, /Fixture Image/);
  assert.doesNotMatch(poll, /event: image|Студийный крупный план/);
  assert.equal(calls.length, 1, "opening picker cannot call the image provider");
  const prior = {role:"assistant", content:poll.split("\n").filter(l => l.startsWith("data: ")).map(l => JSON.parse(l.slice(6)).text ?? "").join("")};
  const b = await run([img, prior, "Fixture Image"], enabled);
  assert.match(b, /event: image/);
  assert.match(b, /fixture-2/);
  assert.match(calls[1][1], /таблетку аспирина/);
  assert.match(calls[1][1], /Студийный крупный план/);
  assert.doesNotMatch(b, /Студийный крупный план/);
  assert.match(await run([photo], { ...enabled, web: false }), /Поиск в интернете/);
  assert.match(await run([img], { ...enabled, image: false }), /Рисовать картинки/);
  assert.equal(calls.length, 2, "settings-off replies never call an external provider");
  const before = routerAttempts;
  const exact = "Найди мне Казахстанкие препараты Ксилометазолин или окси и Цитрамон и цену";
  const firstSearch = await run([exact], enabled, { searchEngine: "tinyfish" });
  assert.match(firstSearch, /event: sources/);
  assert.match(calls.at(-2)[1], /Ксилометазолин.*Цитрамон/);
  assert.equal(selectedEngines.at(-1), "tinyfish");
  assert.equal(routerAttempts, before, "clear lookup bypasses an unreliable classifier");
  const repeat = await run([exact, { role: "assistant", content: "Прежний текст без источников" }, "Найди в интернете"], enabled, { searchEngine: "tinyfish" });
  assert.match(repeat, /event: sources/);
  assert.match(calls.at(-2)[1], /Ксилометазолин.*Цитрамон/);
  assert.equal(selectedEngines.at(-1), "tinyfish");
  assert.equal(routerAttempts, before);
  const searched = await run(["А сколько вообще сейчас стоят эти SSD?"], enabled);
  assert.match(searched, /event: sources/);
  assert.match(searched, /Поиск выполнен/);
  assert.doesNotMatch(searched, /нет доступа/);
  assert.deepEqual(calls.slice(-2), [["search", "актуальные цены на SSD"], ["text"]]);
  assert.match(await run(["Объясни алгоритм найди() без доступа к сети"], enabled), /Обычный ответ/);
  assert.deepEqual(calls.at(-1), ["answer"], "a reserved word does not force a tool");
  const followed = await run([photo, "Давай теперь ай-ай"], enabled);
  assert.match(followed, /event: image/);
  assert.deepEqual(calls.at(-1), ["photo", "ай-ай"]);
  const count = calls.length;
  assert.match(await run(["fixture planner failed"], enabled), /Обычный ответ/);
  assert.deepEqual(calls.slice(count), [["answer"]], "unavailable routing degrades to an answer without tools");
  const retry = await run(["Нашли варианты", "Какие из них есть в Алматы?"], enabled);
  assert.match(retry, /event: sources/);
  assert.deepEqual(calls.at(-2), ["search", "наличие у поставщиков Алматы"]);

});
