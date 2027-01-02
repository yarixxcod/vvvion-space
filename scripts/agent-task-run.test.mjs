// The background runner with a real PostgreSQL engine and a scripted model.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { PGlite } from "@electric-sql/pglite";
import * as agentContext from "../src/lib/ai/agent-context.ts";
import * as chatContext from "../src/lib/ai/chat-context.ts";
import * as calc from "../src/lib/ai/calc.ts";
import * as router from "../src/lib/ai/provider-router.ts";
import * as usage from "../src/lib/ai/provider-usage.ts";
import * as reasoning from "../src/lib/ai/reasoning.ts";
import * as replyLimit from "../src/lib/ai/reply-limit.ts";
import * as engines from "../src/lib/ai/search-engine.ts";
import * as reactions from "../src/lib/ai/question-like.ts";
import * as intent from "../src/lib/ai/chat-intent.ts";
import * as plan from "../src/lib/ai/semantic-plan.ts";
import * as calendar from "../src/lib/calendar/tools.ts";
import * as calendarRule from "../src/lib/calendar/rrule.ts";
import * as calendarTime from "../src/lib/calendar/time.ts";
import * as alarm from "../src/lib/alarm/alarm.ts";
import * as alarmTools from "../src/lib/alarm/tools.ts";
import * as laterCore from "../src/lib/social/later-core.ts";
import * as core from "../src/lib/ai/tasks/core.ts";
import * as loop from "../src/lib/ai/tasks/loop.ts";
import * as health from "../src/lib/ai/provider-health.ts";
import * as ownKey from "../src/lib/ai/tasks/own-key.server.ts";
import * as types from "../src/lib/ai/tasks/types.ts";
import { toolCallsFromMessage } from "../src/lib/ai/agent-loop.ts";

process.env.BETTER_AUTH_SECRET ||= "unit-only-secret";
const CHAT = "chat-0001-0001", MESSAGE = "message-0001";

async function setup() {
  const db = new PGlite();
  await db.exec(`create table "user"(id text primary key); insert into "user" values ('owner'),('other');
    create table image_models(name text primary key, display_name text, created_at timestamptz default now());
    insert into image_models(name, display_name) values ('one','One'),('two','Two');
    create table catalog_models(name text primary key, display_name text, created_at timestamptz default now());
    insert into catalog_models(name, display_name) values ('model','Main'),('service:x','Hidden'),('spare','Spare');`);
  await db.exec(readFileSync("migrations/0106_agent_tasks.sql", "utf8"));
  const makeSql = (session) => async (strings, ...values) => (await session.query(strings.reduce((text, part, i) => text + part + (i < values.length ? `$${i + 1}` : ""), ""), values)).rows;
  const log = { alarms: [], replies: [], delivered: [], pushed: [], tokens: [], events: [], drawn: [], requests: [], calls: [], busy: new Set(), told: [], seen: true, looked: [], remembered: [], sent: [], later: [], friends: [{ id: "aigerim", name: "Айгерим", handle: "aiga" }, { id: "ivan-1", name: "Иван Петров", handle: null }, { id: "ivan-2", name: "Иван Ким", handle: null }] };
  let hold = null;
  const deps = {
    "@/lib/db": { getSql: async () => makeSql(db), withTransaction: (fn) => db.transaction((tx) => fn(makeSql(tx))) },
    "@/lib/ai/agent-web": { createWebTools: () => ({ invoke: async () => JSON.stringify({ sources: [{ title: "Источник", url: "https://a.kz/x", excerpt: "цена" }] }) }) },
    "@/lib/ai/agent-context": agentContext, "@/lib/ai/chat-context": chatContext, "@/lib/ai/calc": calc, "@/lib/ai/provider-router": router, "@/lib/ai/provider-health": health, "./own-key.server.ts": ownKey,
    "@/lib/ai/provider-usage": usage, "@/lib/ai/reasoning": reasoning, "@/lib/ai/reply-limit": replyLimit, "@/lib/ai/search-engine": engines,
    "@/lib/ai/chat-intent": intent, "@/lib/ai/question-like": reactions, "@/lib/ai/semantic-plan": plan, "@/lib/calendar/tools": calendar, "@/lib/calendar/time": calendarTime, "@/lib/calendar/rrule": calendarRule, "@/lib/social/later-core": laterCore, "@/lib/alarm/alarm": alarm, "@/lib/alarm/tools": alarmTools,
    "@/lib/alarm/alarm.server": { AlarmError: class extends Error {}, alarmsOf: async () => ({ alarms: log.alarms, phone: true }), tellPhones: async () => { log.told.push("phones"); }, dropAlarm: async (_user, id) => { log.alarms = log.alarms.filter((row) => row.id !== id); },
      saveAlarm: async (_user, body) => { const row = { ...alarm.cleanAlarm(body, new Date(), body.tz), id: body.id ?? "11111111-1111-4111-8111-111111111111" }; log.alarms = [...log.alarms.filter((old) => old.id !== row.id), row]; return row; } },
    "@/lib/ai/cloud": { finishCloudReply: async (...args) => { log.delivered.push(args); } },
    "@/lib/ai/disk-tools.server": { prepareDiskTools: async () => ({ tools: [], changes: () => [], invoke: async () => "{}" }) },
    "@/lib/ai/mcp-settings.server": { loadAccountMcp: async () => [] }, "@/lib/ai/mcp.server": { prepareMcp: async () => null },
    "@/lib/ai/model-profile": { modelProfile: () => ({ maxOutputTokens: 8_000 }) },
    "@/lib/ai/proxy.server": {
      builtinTargets: (catalog) => [{ url: "https://model.example/v1/chat/completions", headers: new Headers(), secret: "unit", model: catalog.name }],
      callChat: async (url, headers, payload) => {
        log.requests.push(payload);
        log.calls.push({ url, auth: headers.get("authorization"), model: payload.model });
        if (log.busy.has(payload.model)) return { failed: true, response: Response.json({ message: "slow down" }, { status: 429, headers: { "Retry-After": "30" } }), retryAfterMs: 30_000 };
        if (hold) await hold;
        const next = log.replies.shift();
        if (!next) return { failed: true, response: Response.json({ message: "down" }, { status: 503 }) };
        const message = typeof next === "string" ? { role: "assistant", content: next }
          : { role: "assistant", content: null, tool_calls: next.map(([name, args], i) => ({ id: `c${i}`, type: "function", function: { name, arguments: JSON.stringify(args) } })) };
        return { failed: false, response: Response.json({ choices: [{ index: 0, message, finish_reason: typeof next === "string" ? "stop" : "tool_calls" }], usage: { prompt_tokens: 90, completion_tokens: 10, total_tokens: 100 } }) };
      },
      generateImageForUser: async (user, prompt, model) => { log.drawn.push([user, prompt, model]); return { url: "/api/disk/picture-1" }; },
      loadCatalog: async (name) => ({ name, prompt: "", providers: [] }),
      recordAttempt: async () => "attempt", storeTokens: async (_id, n) => { log.tokens.push(n); },
      splitAnswer: (body) => ({ text: body.choices[0].message.content ?? "", reason: "" }), toolCallsOf: (body) => toolCallsFromMessage(body.choices[0].message),
    },
    "@/lib/calendar/http.server": { invokeCalendarTool: async (...args) => { log.events.push(args); return JSON.stringify(args[1] === "calendar_search" ? { ok: true, events: [{ id: "event-1", title: "Стоматолог", starts_at: "2027-01-05T04:00:00.000Z" }, { id: "event-2", title: "Йога", starts_at: "2027-01-06T04:00:00.000Z", repeats: "FREQ=WEEKLY" }] } : { ok: true }); } },
    "@/lib/ai/everyday-tools.server": { OPEN_PLACES: ["ai", "feed"], everydayTools: (_user, places) => ({
      tools: [["calculate", {}], ["search_vvvion", { where: { type: "string", enum: places } }]].map(([name, properties]) => ({ type: "function", function: { name, description: name, parameters: { type: "object", properties } } })),
      invoke: async (name, args) => { log.looked.push([name, args]); return JSON.stringify(name === "calculate" ? { value: 4 } : { found: [] }); },
    }) },
    "@/lib/ai/search.server": { searchWeb: async () => ({ sources: [], summary: { status: "empty" } }) },
    "@/lib/ai/web-image": { webImageTool: { type: "function", function: { name: "send_web_image", parameters: {} } }, createWebImageAttachment: () => async () => "{}" },
    "@/lib/social/disk": { storeDiskImage: async () => null },
    "@/lib/ai/memory-store.server": { applyAgentMemory: async (_user, name, args) => { log.remembered.push([name, args.text]); return { ok: true, text: JSON.stringify({ ok: true, saved: true }) }; } },
    "@/lib/social/messenger": {
      friendsList: async () => log.friends,
      dmWith: async (_user, friend) => ({ id: `room-${friend}` }),
      deliverRoomMessage: async (...args) => { log.sent.push(args); return { id: "m" }; },
    },
    "@/lib/social/later.server": { laterPut: async (...args) => { log.later.push(args); return { id: "l" }; } },
    "@/lib/social/access": { assertActive: async () => ({ banned: false, role: "member" }), assertModelEntitlement: async () => {} },
    "@/lib/social/limits": { enforceDailyLimit: async () => ({ blocked: false }), readEffectiveChatQuota: async () => ({ premium: true, requests: { limit: null, used: 0 }, tokens: { limit: null, used: 0 } }) },
    "@/lib/social/push.server": { pushAgentTask: async (...args) => { log.pushed.push(args[4]); }, seenRecently: async () => log.seen },
    "@/lib/social/telegram-agent.server": { showTaskProgress: async () => { log.told.push("progress"); }, showTaskStopped: async () => { log.told.push("stopped"); }, tellTask: async (user, task, origin) => { log.told.push([user, task.status, origin?.message ?? 0]); } },
    "./core.ts": core, "./loop.ts": loop, "./types.ts": types,
  };
  const load = (path) => {
    const js = ts.transpileModule(readFileSync(path, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    const exports = {};
    new Function("require", "exports", js)((id) => { assert.ok(id in deps, `Missing ${id}`); return deps[id]; }, exports);
    return exports;
  };
  deps["./model.server.ts"] = load("src/lib/ai/tasks/model.server.ts");
  const server = load("src/lib/ai/tasks/run.server.ts");
  const create = (goal, more = {}) => server.createTask({ userId: "owner", chatId: CHAT, messageId: MESSAGE, model: "model", lang: "ru", goal, history: [], privateInput: false,
    options: { autonomy: "auto", web: true, image: true, files: false, engine: "duck", imageModel: "", timeZone: "Asia/Almaty", memory: "", style: "" }, ...more });
  const until = async (id, ...wanted) => {
    for (let i = 0; i < 400; i += 1) {
      const task = await server.readTask("owner", id);
      if (wanted.includes(task?.status)) return task;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    assert.fail(`still ${(await server.readTask("owner", id))?.status}: ${(await server.readTask("owner", id))?.error}`);
  };
  return { db, server, log, create, until, pause: () => { let go; hold = new Promise((resolve) => { go = resolve; }); return () => { hold = null; go(); }; } };
}

test("a job searches, asks which model draws, sleeps, wakes up and delivers the result", async () => {
  const { db, server, log, create, until } = await setup();
  try {
    log.replies.push(
      [["set_plan", { steps: [{ title: "Найти", status: "doing" }, { title: "Нарисовать", status: "todo" }] }], ["web_search", { query: "самокаты" }]],
      [["generate_image", { prompt: "самокат" }]],
    );
    const { id } = await create("Сравни самокаты и нарисуй обложку");
    const waiting = await until(id, "waiting", "failed");
    assert.equal(waiting.question?.kind, "image_model");
    assert.deepEqual(waiting.question.options, [{ id: "one", label: "One" }, { id: "two", label: "Two" }]);
    assert.equal(log.drawn.length, 0);
    assert.deepEqual(log.pushed, ["waiting"]);
    assert.equal(await server.readTask("other", id), null);
    assert.equal(await server.answerTask("other", id, { questionId: waiting.question.id, choice: "two" }), false);
    assert.equal(await server.stopTask("other", id), false);
    assert.equal(await server.answerTask("owner", id, { questionId: waiting.question.id, choice: "nine" }), false);
    log.replies.push([["set_plan", { steps: [{ title: "Найти", status: "done" }, { title: "Нарисовать", status: "done" }] }], ["suggest_next", { items: ["Добавь цены"] }]], "Вот сравнение [Источник](https://a.kz/x)");
    assert.equal(await server.answerTask("owner", id, { questionId: waiting.question.id, choice: "two" }), true);
    assert.equal(await server.answerTask("owner", id, { questionId: waiting.question.id, choice: "one" }), false, "one answer only");
    const done = await until(id, "done", "failed");
    assert.equal(done.status, "done", done.error);
    assert.deepEqual(log.drawn, [["owner", "самокат", "two"]]);
    assert.match(done.result, /Вот сравнение[\s\S]*!\[картинка\]\(\/api\/disk\/picture-1\)/);
    assert.deepEqual(done.next, ["Добавь цены"]);
    assert.deepEqual(done.sources.map((item) => item.url), ["https://a.kz/x"]);
    assert.equal(done.canResume, false);
    assert.deepEqual(done.steps.map((step) => [step.tool, step.status]), [["web_search", "done"], ["generate_image", "done"]]);
    assert.equal(await server.readTask("owner", id, done.rev), "same");
    for (let i = 0; i < 40 && !log.delivered.length; i += 1) await new Promise((resolve) => setTimeout(resolve, 25));
    assert.deepEqual([log.delivered[0][0], log.delivered[0][1], log.delivered[0][2], log.delivered[0][3].content], ["owner", CHAT, MESSAGE, done.result]);
    assert.equal(log.tokens.at(-1), 400);
    assert.deepEqual((await db.query("select state from agent_tasks")).rows, [{ state: null }], "the working history is dropped");
    assert.equal((await server.listTasks("owner"))[0].total, 2);
  } finally { await db.close(); }
});

test("a job left by a dead process goes on, a stopped one does not", async () => {
  const { db, server, log, create, until, pause } = await setup();
  try {
    const release = pause();
    const { id } = await create("Долгая работа");
    await until(id, "running");
    assert.equal(await server.stopTask("owner", id), true);
    release();
    await new Promise((resolve) => setTimeout(resolve, 150));
    const stopped = await server.readTask("owner", id);
    assert.equal(stopped.status, "stopped");
    assert.equal(stopped.canResume, true);
    // another copy of the site took the job and disappeared
    await db.query("update agent_tasks set status = 'running', worker = 'gone', lease_until = now() - interval '1 minute' where id = $1", [id]);
    log.replies.length = 0;
    log.replies.push("Готово");
    await server.pumpTasks();
    assert.equal((await until(id, "done", "failed")).result, "Готово");
  } finally { await db.close(); }
});

test("the calendar changes only after a yes, and a failed job can be continued", async () => {
  const { db, server, log, create, until } = await setup();
  try {
    log.replies.push([["calendar_create", { title: "Созвон", starts_at: "2026-12-26T15:00" }]]);
    const { id } = await create("Запиши созвон");
    const first = await until(id, "waiting", "failed");
    assert.equal(first.question.kind, "approve");
    assert.equal(log.events.length, 0);
    log.replies.push("Не стал записывать");
    await server.answerTask("owner", id, { questionId: first.question.id, choice: "no" });
    await until(id, "done", "failed");
    assert.equal(log.events.length, 0);
    assert.match(JSON.stringify(log.requests.at(-1).messages), /declined/);
    log.replies.push([["calendar_create", { title: "Созвон", starts_at: "2026-12-26T15:00" }]]);
    const again = await create("Запиши созвон");
    const second = await until(again.id, "waiting", "failed");
    log.replies.push("Записал");
    await server.answerTask("owner", again.id, { questionId: second.question.id, choice: "yes" });
    assert.equal((await until(again.id, "done", "failed")).result, "Записал");
    assert.deepEqual(log.events.map((event) => event.slice(0, 2)), [["owner", "calendar_create"]]);
    // continuing a job that stopped halfway keeps what it already knows
    await db.query("update agent_tasks set status = 'failed', state = $1 where id = $2", [JSON.stringify(core.freshState([{ role: "system", content: "s" }, { role: "user", content: "цель" }, { role: "assistant", content: "половина" }], [], false)), id]);
    log.replies.push("Целиком");
    assert.deepEqual(await server.resumeTask("other", id), { error: "missing" });
    assert.deepEqual(await server.resumeTask("owner", id), { ok: true });
    assert.equal((await until(id, "done", "failed")).result, "Целиком");
    assert.match(JSON.stringify(log.requests.at(-1).messages), /половина[\s\S]*Продолжи задание/);
  } finally { await db.close(); }
});

test("no more than three open jobs for one person", async () => {
  const { db, server, create, pause } = await setup();
  const release = pause();
  try {
    const made = [];
    for (let i = 0; i < 3; i += 1) made.push(await create(`Работа ${i}`));
    assert.deepEqual(await create("Лишняя"), { error: "busy" });
    assert.equal((await db.query("select count(*)::int as n from agent_tasks where status = 'running'")).rows[0].n <= 1, true, "one at a time for one person");
    for (const { id } of made) await server.stopTask("owner", id);
  } finally { release(); await new Promise((resolve) => setTimeout(resolve, 100)); await db.close(); }
});

test("a job from the bot reports to the bot, one from the site only when nobody is looking", async () => {
  const { db, server, log, create, until } = await setup();
  try {
    const settle = () => new Promise((resolve) => setTimeout(resolve, 120));
    log.replies.push([["ask_user", { question: "Какой город?" }]]);
    const { id } = await create("Подбери", { options: { autonomy: "auto", web: true, image: false, files: false, engine: "duck", imageModel: "", timeZone: "Asia/Almaty", memory: "", style: "", telegram: { chat: "123", message: 7 } } });
    await until(id, "waiting");
    await settle();
    assert.deepEqual(log.told.filter(Array.isArray), [["owner", "waiting", 7]]);
    assert.deepEqual(log.pushed, [], "no second notification on the phone");
    await server.rememberAsk("owner", id, 15);
    assert.equal((await server.waitingTask("owner", 15)).id, id);
    assert.equal(await server.waitingTask("other", 15), null);
    assert.equal(await server.waitingTask("owner", 16), null);
    assert.equal(await server.stopTask("owner", id), true);
    await settle();
    assert.equal(log.told.at(-1), "stopped");
    log.told.length = 0;
    log.replies.push("Готово");
    await until((await create("С сайта")).id, "done");
    await settle();
    assert.deepEqual(log.told, []);
    assert.deepEqual(log.pushed, ["done"]);
    log.seen = false;
    log.replies.push("Готово");
    await until((await create("С сайта ещё")).id, "done");
    await settle();
    assert.deepEqual(log.told, [["owner", "done", 0]]);
  } finally { await db.close(); }
});

test("a model whose providers answer 429 hands the job to another model and says so", async () => {
  const { db, log, create, until } = await setup();
  try {
    log.busy.add("model");
    log.replies.push([["web_search", { query: "тарифы" }]], "Готово [Источник](https://a.kz/x)");
    const { id } = await create("Собери тарифы");
    const done = await until(id, "done", "failed");
    assert.equal(done.status, "done", done.error);
    assert.deepEqual([...new Set(log.calls.map((call) => call.model))], ["model", "spare"]);
    assert.equal(log.calls.filter((call) => call.model === "model").length, 1, "the busy one rests for a while");
    assert.equal(done.steps.find((step) => step.tool === "switch_model")?.detail, "Spare");
  } finally { await db.close(); }
});

test("a person's own API runs the job, its key is never stored in the open and is erased at the end", async () => {
  const { db, server, log, create, until, pause } = await setup();
  try {
    const go = pause();
    log.replies.push("Готово");
    const { id } = await create("Сделай план", { model: "my-model", own: { url: "https://own.example/v1/chat/completions", secret: "sk-very-private", headers: [{ name: "x-team", value: "1" }] } });
    const { rows: [during] } = await db.query("select options::text as o, state::text as s from agent_tasks where id = $1", [id]);
    assert.ok(/"own"/.test(during.o) && !/sk-very-private/.test(during.o + during.s));
    go();
    const done = await until(id, "done", "failed");
    assert.equal(done.status, "done", done.error);
    assert.deepEqual(log.calls[0], { url: "https://own.example/v1/chat/completions", auth: "Bearer sk-very-private", model: "my-model" });
    const { rows: [after] } = await db.query("select options from agent_tasks where id = $1", [id]);
    assert.equal(after.options.own, undefined);
    assert.throws(() => ownKey.openOwnApi(ownKey.sealOwnApi({ url: "u", secret: "s", headers: [] }, "owner", "a"), "other", "a"));
    assert.equal(await server.readTask("other", id), null);
  } finally { await db.close(); }
});

test("the calendar is changed only after the person has seen the very event, in the time of the person", async () => {
  const { db, server, log, create, until } = await setup();
  try {
    log.replies.push([["calendar_delete", { id: "event-1" }]], [["calendar_search", { query: "врач" }]], [["calendar_delete", { id: "event-2" }]], [["calendar_update", { id: "event-1", starts_at: "2027-01-05T11:00" }]]);
    const { id } = await create("Перенеси стоматолога на 11");
    const waiting = await until(id, "waiting", "failed");
    // An unseen event and a repeated one without its days never reach the form.
    assert.deepEqual(log.events.map((item) => item[1]), ["calendar_search"]);
    assert.equal(waiting.question.tool, "calendar_update");
    assert.match(waiting.question.lines[0], /Изменить: Стоматолог, .*09:00/);
    assert.match(waiting.question.lines.join(" "), /Время: .*11:00/);
    log.replies.push("Перенёс.");
    assert.equal(await server.answerTask("owner", id, { questionId: waiting.question.id, choice: "yes" }), true);
    await until(id, "done", "failed");
    const [user, name, args, zone] = log.events.at(-1);
    assert.deepEqual([user, name, args.id, args.confirm, zone], ["owner", "calendar_update", "event-1", true, "Asia/Almaty"]);
  } finally { await db.close(); }
});

test("an alarm is set at once and taken away only by its own id", async () => {
  const { db, log, create, until } = await setup();
  try {
    log.replies.push([["alarm_set", { time: "7:30", days: ["mon", "tue", "wed", "thu", "fri"], label: "Работа" }]], [["alarm_off", { id: "nothing", remove: true }]], "Поставил.");
    const { id } = await create("Поставь будильник на 7:30 по будням");
    const done = await until(id, "done", "waiting", "failed");
    assert.equal(done.status, "done");
    assert.deepEqual(log.alarms.map((row) => [row.hour, row.minute, row.days, row.label, row.on]), [[7, 30, 31, "Работа", true]]);
    assert.ok(log.told.includes("phones"));
    const said = log.requests.flatMap((request) => request.messages).filter((message) => message.role === "tool").map((message) => message.content).join("\n");
    assert.match(said, /по будням/); assert.match(said, /alarm_list/);
  } finally { await db.close(); }
});

test("a message goes to the friend on the form and only after a yes", async () => {
  const { db, server, log, create, until } = await setup();
  try {
    const at = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    log.replies.push([["message_friend", { friend: "Иван", text: "Привет" }]], [["message_friend", { friend: "Айгерим", text: "Доброе утро!", at: `${at}T09:00` }]]);
    const { id } = await create("Напиши Айгерим послезавтра в 9 доброе утро");
    const first = await until(id, "waiting", "failed");
    assert.deepEqual(first.question.lines.slice(0, 1), ["Кому: Айгерим (@aiga)"]);
    assert.match(first.question.lines[1], /Отправить: .*09:00/);
    assert.equal(first.question.lines[2], "Доброе утро!");
    assert.equal(log.later.length + log.sent.length, 0);
    log.friends.push({ id: "other-aigerim", name: "Айгерим", handle: null });
    log.replies.push([["message_friend", { friend: "@aiga", text: "И ещё" }]]);
    await server.answerTask("owner", id, { questionId: first.question.id, choice: "yes" });
    const second = await until(id, "waiting", "failed");
    assert.deepEqual(log.later, [["owner", { roomId: "room-aigerim", body: "Доброе утро!", dueAt: `${at}T04:00:00.000Z` }]]);
    assert.equal(second.question.lines[1], "Отправить сразу");
    log.replies.push("Готово.");
    await server.answerTask("owner", id, { questionId: second.question.id, choice: "no" });
    await until(id, "done", "failed");
    assert.equal(log.sent.length, 0);
  } finally { await db.close(); }
});

test("conversations are opened to the model once for a job, memory is asked about each time", async () => {
  const { db, server, log, create, until } = await setup();
  try {
    log.replies.push([["search_vvvion", { query: "билеты", where: "chats" }]]);
    const { id } = await create("Что мне писали про билеты? Запомни дату", { options: { autonomy: "auto", web: true, image: false, files: false, engine: "duck", imageModel: "", timeZone: "UTC", memory: "", remember: true, style: "" } });
    const look = await until(id, "waiting", "failed");
    assert.equal(look.question.tool, "search_vvvion");
    assert.equal(log.looked.length, 0);
    log.replies.push([["search_vvvion", { query: "билет", where: "chats" }]], [["memory_save", { text: "Вылет 5 января" }]]);
    await server.answerTask("owner", id, { questionId: look.question.id, choice: "yes" });
    const memory = await until(id, "waiting", "failed");
    assert.equal(log.looked.length, 2);
    assert.deepEqual(memory.question.lines, ["Запомнить: Вылет 5 января"]);
    assert.equal(log.remembered.length, 0);
    log.replies.push("Готово.");
    await server.answerTask("owner", id, { questionId: memory.question.id, choice: "yes" });
    await until(id, "done", "failed");
    assert.deepEqual(log.remembered, [["memory_save", "Вылет 5 января"]]);
  } finally { await db.close(); }
});
