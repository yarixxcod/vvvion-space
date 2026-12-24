import assert from "node:assert/strict";
import test from "node:test";
import { answerResult, citedSources, freshState, mayOpen, parsePlan, parseReview, pruneWire, taskTitle, urlsIn, type TaskState } from "./core.ts";
import { runHelper, runTaskLoop, type ModelReply, type TaskDeps, type TaskProgress, type TaskTool } from "./loop.ts";

const progress = (): TaskProgress => ({ plan: [], steps: [], question: null, images: [], files: [], sources: [], next: [], tokens: 0 });
const start = () => freshState([{ role: "system", content: "s" }, { role: "user", content: "задание" }], [], false);
const say = (text: string, more: Partial<Extract<ModelReply, { ok: true }>> = {}): ModelReply => ({ ok: true, text, calls: [], tokens: 100, cut: false, plain: false, ...more });
const callTools = (...calls: [string, unknown][]): ModelReply => say("", { calls: calls.map(([name, args], i) => ({ id: `c${i}`, name, args: JSON.stringify(args) })) });
const tool = (name: string, run: TaskTool["run"], more: Partial<TaskTool> = {}): [string, TaskTool] => [name, { kind: "read", schema: { type: "function", function: { name } }, run, ...more }];

function deps(replies: ModelReply[], tools: [string, TaskTool][] = [], more: Partial<TaskDeps> = {}) {
  const asked: { messages: unknown[]; tools: boolean }[] = [];
  const saves: string[] = [];
  const all: TaskDeps = {
    model: async (messages, schemas) => { asked.push({ messages: structuredClone(messages), tools: Boolean(schemas) }); const next = replies.shift(); assert.ok(next, "unexpected model call"); return next; },
    tools: new Map(tools), save: async (state) => { saves.push(JSON.stringify(state)); return true; }, touch: () => {}, left: () => 100_000,
    sleep: async () => {}, signal: new AbortController().signal, now: () => 1_000, ...more,
  };
  return { all, asked, saves };
}

test("plan, parallel reads, a write and the answer", async () => {
  const order: string[] = [];
  let together = 0, peak = 0;
  const read = tool("web_search", async (args) => { together += 1; peak = Math.max(peak, together); await new Promise((r) => setTimeout(r, 5)); together -= 1; order.push(String(args.query)); return { text: "{}", links: [{ title: "A", url: "https://a.kz/" }], note: "1" }; });
  const write = tool("save_my_text", async () => { order.push("write"); return { text: '{"saved":true}', files: [{ id: "f1", name: "Отчёт.md", url: "/api/disk/f1" }] }; }, { kind: "write" });
  const p = progress(), state = start();
  const { all, saves } = deps([
    callTools(["set_plan", { steps: [{ title: "Найти", status: "doing" }, { title: "Записать", status: "todo" }] }], ["web_search", { query: "a" }], ["web_search", { query: "b" }], ["save_my_text", { name: "x" }]),
    callTools(["set_plan", { steps: [{ title: "Найти", status: "done" }, { title: "Записать", status: "done" }] }], ["suggest_next", { items: ["Сделай таблицу"] }]),
    say("Черновик"), say('{"ok":true,"issues":[]}'),
  ], [read, write]);
  assert.deepEqual(await runTaskLoop("задание", state, p, all), { kind: "done", text: "Черновик" });
  assert.equal(peak, 2);
  assert.deepEqual(order, ["a", "b", "write"]);
  assert.ok(saves.some((s) => s.includes('"started":true')), "a write is marked before it runs");
  assert.deepEqual(p.plan.map((x) => x.status), ["done", "done"]);
  assert.deepEqual(p.next, ["Сделай таблицу"]);
  assert.equal(p.files[0]!.name, "Отчёт.md");
  assert.deepEqual(p.steps.map((x) => [x.tool, x.status]), [["web_search", "done"], ["web_search", "done"], ["save_my_text", "done"], ["review", "done"]]);
  assert.equal(p.tokens, 400);
});

test("a form puts the job to sleep and the answer continues the same call", async () => {
  const drawn: string[] = [];
  const state = start();
  const draw = tool("generate_image", async () => { drawn.push(state.imageModel); return { text: '{"url":"/api/disk/i"}', image: "/api/disk/i" }; },
    { kind: "write", gate: (args, call) => state.imageModel ? null : { id: call.id, kind: "image_model", prompt: String(args.prompt), options: [{ id: "one", label: "One" }, { id: "two", label: "Two" }] } });
  const p = progress();
  const first = deps([callTools(["generate_image", { prompt: "кот" }])], [draw]);
  assert.deepEqual(await runTaskLoop("з", state, p, first.all), { kind: "waiting" });
  assert.equal(p.question?.kind, "image_model");
  assert.equal(p.steps[0]!.status, "waiting");
  assert.equal(drawn.length, 0);
  const question = p.question!;
  assert.equal(answerResult(question, { questionId: question.id, choice: "three" }), null, "only an offered model");
  assert.equal(answerResult(question, { questionId: "other", choice: "two" }), null);
  // what the server does with the answer, after a full round trip through the database
  const stored = JSON.parse(JSON.stringify(state)) as TaskState;
  Object.assign(state, stored, { imageModel: answerResult(question, { questionId: question.id, choice: "two" })!.choice });
  state.pending[0]!.approved = true; p.question = null;
  const second = deps([say("Готово ![](/api/disk/i)")], [draw]);
  assert.equal((await runTaskLoop("з", state, p, second.all)).kind, "done");
  assert.deepEqual(drawn, ["two"]);
  assert.deepEqual(p.images, ["/api/disk/i"]);
});

test("ask_user waits, a refusal is a result", async () => {
  const state = start(), p = progress();
  assert.equal((await runTaskLoop("з", state, p, deps([callTools(["ask_user", { question: "Какой город?", options: ["Алматы", "Астана"] }])]).all)).kind, "waiting");
  const q = p.question!;
  assert.equal(q.kind, "ask");
  assert.deepEqual(answerResult(q, { questionId: q.id, text: "Шымкент" }), { ok: true, choice: "", text: "Шымкент" });
  const approve = { id: "1", kind: "approve" as const, tool: "calendar_create", lines: [] };
  assert.equal(answerResult(approve, { questionId: "1", choice: "no" })!.ok, false);
  assert.equal(answerResult(approve, { questionId: "1", choice: "maybe" }), null);
});

test("a write interrupted by a restart is never repeated blindly", async () => {
  let runs = 0;
  const write = tool("calendar_create", async () => { runs += 1; return { text: "{}" }; }, { kind: "write" });
  const state = start(), p = progress();
  state.wire.push({ role: "assistant", content: null, tool_calls: [{ id: "x", type: "function", function: { name: "calendar_create", arguments: "{}" } }] });
  state.pending = [{ id: "x", name: "calendar_create", args: "{}", started: true }];
  const { all, asked } = deps([say("Проверю")], [write]);
  await runTaskLoop("з", state, p, all);
  assert.equal(runs, 0);
  assert.match(JSON.stringify(asked[0]!.messages), /результат неизвестен/);
});

test("stop, budget, repeated failures and repeated calls", async () => {
  const read = tool("web_search", async () => ({ text: '{"sources":[]}' }));
  assert.equal((await runTaskLoop("з", start(), progress(), deps([callTools(["web_search", { query: "a" }])], [read], { save: async () => false }).all)).kind, "stopped");
  let left = 50_000;
  const low = deps([callTools(["web_search", { query: "a" }]), say("Что успел")], [read], { left: () => left, save: async () => { left = 5_000; return true; } });
  assert.deepEqual(await runTaskLoop("з", start(), progress(), low.all), { kind: "done", text: "Что успел", partial: true });
  assert.equal(low.asked[1]!.tools, false);
  const bad: ModelReply = { ok: false, error: "provider" };
  assert.deepEqual(await runTaskLoop("з", start(), progress(), deps([bad, bad, bad]).all), { kind: "failed", error: "provider" });
  let calls = 0;
  const p = progress();
  const counted = tool("web_search", async () => { calls += 1; return { text: "{}" }; });
  const same = () => callTools(["web_search", { query: "a" }]);
  await runTaskLoop("з", start(), p, deps([same(), same(), same(), say("ok")], [counted]).all);
  assert.equal(calls, 2);
  assert.equal(p.steps.at(-1)!.status, "error");
});

test("the check before delivery sends the work back once", async () => {
  const sources = Array.from({ length: 4 }, (_, i) => ({ title: `S${i}`, url: `https://s${i}.kz/`, snippet: "" }));
  const read = tool("web_search", async () => ({ text: "{}", sources }));
  const { all, asked } = deps([callTools(["web_search", { query: "a" }]), say("Первый"), say('{"ok":false,"issues":["Нет цен"]}'), say("Второй")], [read]);
  assert.deepEqual(await runTaskLoop("цены", start(), progress(), all), { kind: "done", text: "Второй" });
  assert.match(JSON.stringify(asked[3]!.messages), /Нет цен/);
  assert.deepEqual(parseReview("не знаю"), { ok: true, issues: [] });
});

test("calls written as text by smaller models work", async () => {
  let query = "";
  const read = tool("web_search", async (args) => { query = String(args.query); return { text: "{}" }; });
  const result = await runTaskLoop("з", start(), progress(), deps([say('{"tool":"web_search","arguments":{"query":"курс"}}', { plain: true }), say('{"answer":"Готово"}', { plain: true })], [read]).all);
  assert.equal(query, "курс");
  assert.deepEqual(result, { kind: "done", text: "Готово" });
});

test("a helper returns text and spends counted tokens", async () => {
  let spent = 0;
  const read = tool("web_search", async () => ({ text: "{}" }));
  const { all } = deps([callTools(["web_search", { query: "a" }], ["generate_image", { prompt: "x" }]), say("Вывод https://a.kz/x")], [read]);
  assert.equal(await runHelper("вопрос", all, false, (n) => { spent += n; }), "Вывод https://a.kz/x");
  assert.equal(spent, 200);
});

test("after private data only addresses already seen can be opened", () => {
  const seen = { known: ["https://shop.kz/item?id=1"], privateRead: true, memory: false };
  assert.equal(mayOpen("https://shop.kz/item?id=1#a", seen), true);
  assert.equal(mayOpen("https://evil.kz/?d=secret", seen), false);
  assert.equal(mayOpen("https://shop.kz/item?id=1&d=secret", seen), false);
  assert.equal(mayOpen("https://docs.kz/guide", { ...seen, privateRead: false }), true);
  assert.equal(mayOpen("https://docs.kz/guide?q=1", { ...seen, privateRead: false }), false);
  assert.equal(mayOpen("https://docs.kz/guide", { ...seen, privateRead: false, memory: true }), false);
  assert.equal(mayOpen("http://shop.kz/", { ...seen, privateRead: false }), false);
  assert.deepEqual(urlsIn("см. https://a.kz/b, и (https://c.kz/d)."), ["https://a.kz/b", "https://c.kz/d"]);
});

test("plan, title, history and sources", () => {
  assert.deepEqual(parsePlan({ steps: [{ title: " А ", status: "in_progress" }, "Б", { task: "В", completed: true }, {}, 5] }), [{ title: "А", status: "doing" }, { title: "Б", status: "todo" }, { title: "В", status: "done" }]);
  assert.equal(taskTitle("Сравни тарифы\n\nФайл «a.txt»:\nсекрет"), "Сравни тарифы");
  const wire = [{ role: "system", content: "s" }, { role: "user", content: "u" }, ...Array.from({ length: 8 }, () => ({ role: "tool", content: "x".repeat(5_000), tool_call_id: "1" }))];
  const cut = pruneWire(wire);
  assert.equal(cut.length, wire.length);
  assert.equal(cut.filter((item) => String(item.content).length === 5_000).length, 5);
  const list = [{ title: "A", url: "https://a.kz/", snippet: "" }, { title: "B", url: "https://b.kz/", snippet: "" }];
  assert.deepEqual(citedSources(list, "вот https://b.kz/").map((item) => item.title), ["B"]);
});
