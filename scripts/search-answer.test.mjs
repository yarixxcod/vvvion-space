import test from "node:test";
import assert from "node:assert/strict";
import { runAgentLoop, toolCallsFromMessage } from "../src/lib/ai/agent-loop.ts";
import { chatContextWindow, resolveChatTokenBudget } from "../src/lib/ai/chat-context.ts";
import { ANSWER_TOKENS, modelProfile } from "../src/lib/ai/model-profile.ts";
import { focusedText, pageBody } from "../src/lib/ai/page-text.ts";
import { receiptDigest } from "../src/lib/ai/receipt-digest.ts";
import { createTurnEvidence } from "../src/lib/ai/turn-evidence.ts";
import { rankSources } from "../src/lib/ai/search-rank.ts";

const reply = (message, finish_reason = "stop", total_tokens = 500) => ({ failed: false, response: Response.json({ choices: [{ message, finish_reason }], usage: { total_tokens } }) });
const call = (id, name, args) => reply({ tool_calls: [{ id, function: { name, arguments: JSON.stringify(args) } }] }, "tool_calls", 9_000);
const sse = (...events) => ({ failed: false, response: new Response([...events, "[DONE]"].map((item) => `data: ${typeof item === "string" ? item : JSON.stringify(item)}\n\n`).join(""), { headers: { "content-type": "text/event-stream" } }) });
const found = JSON.stringify({ sources: [{ n: 1, title: "Отзывы о кухне", url: "https://example.kz/reviews", excerpt: "Хвалят плов и быструю раздачу." }] });
const base = (more) => ({
  wire: [{ role: "system", content: "s" }, { role: "user", content: "Найди о них отзывы" }],
  payload: { model: "m", max_tokens: 32_768, tools: [{ function: { name: "web_search" } }] },
  split: ({ choices: [{ message }] }) => ({ text: message.content || "", reason: message.reasoning_content || "" }),
  calls: ({ choices: [{ message }] }) => toolCallsFromMessage(message),
  usage: (usage) => usage, hasChanges: () => false, invoke: async () => found,
  signal: AbortSignal.timeout(5_000), contextWindowTokens: 128_000, maxTurnTokens: 480_000, ...more,
});

test("a deep thinking model has room for the answer in the usual budget", () => {
  const budget = resolveChatTokenBudget("deepseek-v4", [], false, ANSWER_TOKENS, (id) => modelProfile(id).maxOutputTokens);
  assert.deepEqual(budget, { contextWindow: 128_000, outputTokens: 32_000 });
  assert.equal(chatContextWindow("unknown-alias", false), 65_536);
});

test("ten searches in a row still end with a written answer, not with a notice about tools", async () => {
  let round = 0;
  const result = await runAgentLoop(base({
    send: async ({ max_tokens }) => {
      if (round++ < 10) return call(`c${round}`, "web_search", { query: `отзывы ${round}` });
      assert.ok(max_tokens > 16_000);
      return reply({ content: "Отзывы в основном хорошие [1](https://example.kz/reviews)." });
    },
  }));
  assert.match(result.text, /в основном хорошие/);
  assert.equal(result.truncated, undefined);
});

test("the spent budget of a turn does not take the room of the final answer; a cut answer is written on", async () => {
  let round = 0, closes = 0;
  const result = await runAgentLoop(base({
    maxTurnTokens: 10_000,
    send: async () => { round++; return call(`c${round}`, "web_search", { query: `q${round}` }); },
    sendCloseout: async ({ max_tokens, messages }) => {
      closes++;
      assert.ok(max_tokens > 16_000);
      assert.match(JSON.stringify(messages), /Хвалят плов/);
      return closes === 1 ? reply({ content: "Первая часть." }, "length") : reply({ content: "Вторая часть." });
    },
  }));
  assert.equal(result.text, "Первая часть.\n\nВторая часть.");
  assert.equal(result.truncated, undefined);
});

test("an empty closing reply is tried again; without any the person sees the findings themselves", async () => {
  for (const alive of [true, false]) {
    let round = 0, closes = 0;
    const result = await runAgentLoop(base({
      send: async () => round++ ? { failed: true, response: Response.json({ message: "busy" }, { status: 502 }) } : call("c1", "web_search", { query: "отзывы" }),
      sendCloseout: async () => { closes++; return alive && closes === 3 ? reply({ content: "Собрал ответ." }) : reply({ content: "", reasoning_content: "думаю" }, "length"); },
    }));
    if (alive) assert.equal(result.text, "Собрал ответ.");
    else { assert.match(result.text, /\[Отзывы о кухне\]\(https:\/\/example\.kz\/reviews\): Хвалят плов/); assert.equal(result.truncated, undefined); }
  }
});

test("a provider with a smaller window gets a smaller request instead of a failure", async () => {
  const sizes = [];
  let round = 0;
  const result = await runAgentLoop(base({
    wire: [{ role: "system", content: "s" }, { role: "user", content: "старое ".repeat(12_000) }, { role: "assistant", content: "да" }, { role: "user", content: "Вопрос" }],
    send: async ({ messages }) => {
      sizes.push(JSON.stringify(messages).length);
      return round++ < 1 ? { failed: true, response: Response.json({ message: "Провайдер отказал", detail: "400 maximum context length is 65536 tokens" }, { status: 400 }) } : reply({ content: "Ответ" });
    },
  }));
  assert.equal(result.text, "Ответ");
  assert.ok(sizes[1] < sizes[0]);
});

test("later steps come as a stream too", async () => {
  let round = 0;
  const seen = [];
  const result = await runAgentLoop(base({
    streamFirstRound: true, streamRounds: true,
    send: async ({ stream }) => {
      seen.push(stream);
      if (round++ === 0) return sse({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: "c1", type: "function", function: { name: "web_search", arguments: '{"query":"отзывы"}' } }] } }] }, { choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] });
      return sse({ choices: [{ index: 0, delta: { content: "Длинный ответ по источникам." } }] }, { choices: [{ index: 0, delta: {}, finish_reason: "stop" }] });
    },
  }));
  assert.deepEqual(seen, [true, true]);
  assert.equal(result.text, "Длинный ответ по источникам.");
});

test("a page gives its text without menus, and a long one its parts on the topic", () => {
  const filler = Array.from({ length: 60 }, (_, i) => `<p>Абзац ${i} о разном: ${"слова и ещё слова ".repeat(18)}</p>`).join("");
  const html = `<html><title>Кухня</title><header>Шапка</header><nav><a href="/">Главная</a></nav><main><ul><li><a href="/a">Ссылка меню раз</a></li></ul><h1>О кухне</h1>${filler}<p>Доставка в больницу занимает сорок минут.</p><p>Мы используем cookie</p></main><footer>Подвал</footer></html>`;
  const text = pageBody(html);
  assert.match(text, /^Кухня\n/);
  assert.doesNotMatch(text, /Шапка|Главная|Ссылка меню|cookie|Подвал/);
  const part = focusedText(text, "доставка в больницу", 3_000);
  assert.ok(part.length <= 3_000);
  assert.match(part, /сорок минут/);
  assert.equal(focusedText(text, "квантовая хромодинамика", 3_000), null);
});

test("the digest survives a cut receipt and never trusts a broken address", () => {
  const cut = JSON.stringify({ sources: [{ title: "Первый", url: "https://a.kz/1", excerpt: "раз" }, { title: "Плохой", url: "javascript:1", excerpt: "x" }, { title: "Второй", url: "https://b.kz/2", excerpt: "два" }] }).slice(0, 150);
  assert.match(receiptDigest([{ tool: "web_search", result: cut }]), /https:\/\/a\.kz\/1/);
  assert.doesNotMatch(receiptDigest([{ tool: "web_search", result: cut }]), /javascript/);
  assert.equal(receiptDigest([{ tool: "web_search", result: "{}" }]), "");
});

test("the next question of the same talk sees what was found, another talk and an old search do not", () => {
  let now = 1_000;
  const memory = createTurnEvidence(() => now);
  memory.add("u", "c", "кейтеринг", [{ title: "Кухня", url: "https://a.kz", text: "коротко" }]);
  memory.add("u", "c", "", [{ title: "Кухня", url: "https://a.kz", text: "полный текст страницы про цены" }]);
  assert.match(memory.note("u", "c"), /полный текст страницы/);
  assert.match(memory.note("u", "c"), /кейтеринг/);
  assert.equal(memory.note("u", "other"), "");
  assert.equal(memory.note("stranger", "c"), "");
  now += 4 * 60 * 60_000;
  assert.equal(memory.note("u", "c"), "");
});

test("ranking drops boards of pictures and pages about another thing", () => {
  const row = (title, url, snippet = "") => ({ title, url, snippet });
  const ranked = rankSources("погода Алматы завтра", [
    row("Погода в Алматы на завтра", "https://a.kz/almaty", "Алматы завтра"),
    row("Погода картинки Алматы завтра", "https://www.pinterest.com/x"),
    row("Погода вообще", "https://b.kz/x"),
  ]);
  assert.deepEqual(ranked.map((item) => item.url), ["https://a.kz/almaty"]);
});
