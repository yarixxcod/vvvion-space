import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as crypto from "node:crypto";
import typescript from "typescript";
import { adaptChatStream, MobileReplay } from "../src/lib/mobile/chat-stream.ts";
const chars = new TextEncoder();
const decode = new TextDecoder();
const early = "retry: 3000\n: connected\n\n";

function chatFixture({ gate, chunk, tick } = {}) {
  const receipts = new Map();
  let requests = 0;
  let actualRequest;
  const valid = new Set(["alice", "bob"]);
  const sql = (strings, ...params) => {
    const text = strings.join(" ");
    if (text.includes("select key")) return [{ key: "persisted-test-key" }];
    if (text.includes("with expired")) return Promise.resolve([]);
    const [owner, key, op, fp] = params;
    const composite = [owner, key, op].join(":");
    if (text.includes("insert into mobile_chat_keys")) {
      if (receipts.has(composite)) return [];
      receipts.set(composite, fp);
      return [{ fingerprint: fp }];
    }
    return [{ fingerprint: receipts.get(composite) }];
  };
  const exports = {};
  const code = typescript.transpileModule(readFileSync(new URL("../src/lib/mobile/chat.server.ts", import.meta.url), "utf8"), {
    compilerOptions: { module: typescript.ModuleKind.CommonJS, target: typescript.ScriptTarget.ES2022 },
  }).outputText;
  const deps = {
    "node:crypto": crypto,
    "@/lib/ai/proxy.server": { async handleChat(request, actor) {
      requests++;
      actualRequest = {request, actor, body: await request.json()};
      if (gate) await gate;
      const frame = chunk ?? 'event: delta\ndata: {"text":"Привет"}\n\nevent: usage\ndata: {"usage":{"prompt_tokens":12,"completion_tokens":2}}\n\nevent: done\ndata: {}\n\n';
      if (tick) tick(request.signal);
      return new Response(frame, { headers: { "content-type": "text/event-stream" } });
    } },
    "@/lib/ai/chat-rate.server": { checkChatRate: async () => 200 },
    "@/lib/ai/reasoning": { parseReasoningChoice: (value) => ["off", "auto", "low", "medium", "high", "xhigh", "max"].includes(value) ? value : undefined },
    "@/lib/ai/calc": { pluginNote: () => "ask-note" },
    "@/lib/ai/ai-settings.server": { readAiSettings: async () => ({ known: false, face: "pebble", prompt: null, voice: false }), memoryFor: async () => ({ on: false, texts: [] }) },
    "@/lib/ai/assistant-name.server": { readAssistantName: async () => null },
    "@/lib/ai/defaults": { DEFAULT_NAME: "VVVion" },
    "@/lib/ai/voice-turn": { VOICE_PROMPT: "voice-note" },
    "@/lib/ai/guest-limit": { ACCOUNT_REQUIRED_MESSAGE: "Нужен аккаунт." },
    "@/lib/db": { getSql: async () => sql },
    "@/lib/mirror-identity.server": { clientAddress: () => "local" },
    "@/lib/social/access": { assertActive: async () => ({ banned: false }) },
    "./http.server": {
      mobileActor: async req => valid.has(req.headers.get("authorization")) ? { id: req.headers.get("authorization") } : null,
      mobileErrorReply: (_req, status, message) => Response.json({ code: status, message }, { status }),
      mobileJson: (_req, b) => Response.json(b),
      mobileMutationAllowed: req => req.headers.get("origin") === "https://vvvion.space" && req.headers.get("x-vvvion-app") === "1",
    },
    "./chat-stream.ts": { adaptChatStream, MobileReplay },
    "./ai.server": {
      openTurn: async (userId, input, messageId) => {
        if (input.files) throw new Error("Файл не найден. Приложите его ещё раз");
        return { saved: Boolean(input.save), messages: [{ role: "user", content: `${userId}:${messageId}:${input.images?.length ?? 0}` }] };
      },
      failTurn: async () => undefined,
    },
  };
  new Function("require", "exports", code)(name => {
    if (!(name in deps)) throw new Error(name);
    return deps[name];
  }, exports);
  return { ...exports, requests: () => requests, actual: () => actualRequest };
}

const sample = { kind: "builtin", stream: true, model: "fixture-model", messages: [{ role: "user", content: "Привет" }], chatId: "fixture-chat" };
function req(key, { actor = "alice", body = sample, add = {} } = {}) {
  const headers = { origin: "https://vvvion.space", "x-vvvion-app": "1", "idempotency-key": key, "content-type": "application/json", ...add };
  if (actor) headers.authorization = actor;
  return new Request("https://vvvion.space/api/mobile/v1/chat", { method:"POST", headers, body:JSON.stringify(body) });
}

test("adapter buffers split UTF-8/CRLF and sends only public mobile SSE fields", async () => {
  const source = chars.encode('event: reason\r\ndata: {"text":"hidden"}\r\n\r\nevent: delta\r\ndata: {"text":"А"}\r\n\r\nevent: usage\ndata: {"usage":{"prompt_tokens":12,"completion_tokens":2}}\n\nevent: error\ndata: {"message":"secret fixture"}\n\nevent: done\ndata: {}\n\n');
  const upstream = new ReadableStream({ start(c) { for (const byte of source) c.enqueue(Uint8Array.of(byte)); c.close(); } });
  const result = [];
  assert.equal(await adaptChatStream(upstream, e => result.push(e), new AbortController().signal), true);
  assert.deepEqual(result.slice(0, 2), [{ data: { delta: "А" } }, { data: { usage: { in: 12, out: 2 } } }]);
  assert.equal(result.at(-1).event, "error");
  assert.doesNotMatch(JSON.stringify(result), /secret fixture|hidden/);
});

test("mobile chat forwards authorized agent options and replays bounded tool events", async () => {
  const events = [
    ["step", { id: "save", tool: "save_my_text", label: "Сохраняю", status: "done", arguments: { secret: "private-fixture" } }],
    ["sources", { sources: [{ title: "Источник", url: "https://example.test/article", snippet: "Текст" }, { title: "unsafe", url: "javascript:alert(1)" }] }],
    ["image", { url: "/api/disk/fixture-image" }],
    ["done", {}],
  ].map(([event, data]) => "event: " + event + "\ndata: " + JSON.stringify(data) + "\n\n").join("");
  const fixture = chatFixture({ chunk: events });
  const body = { ...sample, agent: { autonomy: "auto", web: false, image: true, files: true } };
  const response = await fixture.mobileChat(req("agent-mobile-1", { body }));
  const runId = response.headers.get("x-vvvion-stream-id");
  const text = await response.text();
  assert.match(text, /event: step/);
  assert.match(text, /event: sources/);
  assert.match(text, /event: image/);
  assert.match(text, /fixture-image/);
  assert.doesNotMatch(text, /private-fixture|javascript/);
  // An older app says nothing of the other engines: they stand in when the chosen one is closed.
  assert.deepEqual(fixture.actual().body.agent, { ...body.agent, fallback: true });
  const resumed = await fixture.mobileChat(req("agent-mobile-1", { body, add:{ "last-event-id": runId + ".1" } }));
  assert.match(await resumed.text(), /event: image/);
  assert.equal(fixture.requests(), 1);
  const guest = await fixture.mobileChat(req("agent-mobile-2", { actor:null, body }));
  await guest.text();
  assert.deepEqual(fixture.actual().body.agent, { ...body.agent, image: false, files: false, fallback: true });
});

test("in-memory replay provides heartbeat then releases timers on cancel", async () => {
  const run = new MobileReplay("fixture");
  const stream = run.subscribe(0, new AbortController().signal, 10).getReader();
  assert.equal(decode.decode((await stream.read()).value), early);
  assert.equal(decode.decode((await stream.read()).value), ": ping\n\n");
  const queued = stream.read();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(run.references.size, 1);
  await stream.cancel();
  await queued;
  assert.equal(run.references.size, 0);
});

test("mobile POST returns early bytes, scopes private resumptions, and never starts a duplicate", async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const fixture = chatFixture({ gate });
  const r = await fixture.mobileChat(req("shared-key-1"));
  assert.equal(r.status, 200);
  assert.match(r.headers.get("cache-control"), /private, no-store/);
  const reader = r.body.getReader();
  assert.equal(decode.decode((await reader.read()).value), early);
  const runId = r.headers.get("x-vvvion-stream-id");
  // The settings of the account are read before the model is asked.
  await new Promise((next) => setImmediate(next));
  assert.equal(fixture.requests(), 1);
  assert.equal((await fixture.mobileChat(req("shared-key-1", {actor:"bob", add:{"last-event-id":runId + ".0"}}))).status, 404);
  assert.equal((await fixture.mobileChat(req("shared-key-1", {body:{ ...sample, model:"else" }}))).status, 409);
  await reader.cancel();
  const resumed = await fixture.mobileChat(req("shared-key-1", {add:{"last-event-id":runId + ".0"}}));
  release();
  const text = await resumed.text();
  assert.match(text, /"delta":"Привет"/);
  assert.match(text, /"usage":\{"in":12,"out":2\}/);
  assert.match(text, /"done":true,"messageId":"[a-f0-9-]+"/);
  assert.equal(fixture.requests(), 1);
  assert.deepEqual(fixture.actual().actor, { mobileActorId: "alice" });
  assert.equal(fixture.actual().body.kind, "builtin");
  const suffix = await fixture.mobileChat(req("shared-key-1", {add:{"last-event-id":runId + ".1"}}));
  assert.doesNotMatch(await suffix.text(), /"delta"/);
});

test("guest identity preserves the legacy quota cookie, shares replay only with both cookies, and closes on stop", async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const fixture = chatFixture({ gate });
  const first = await fixture.mobileChat(req("guest-start1", { actor:null }));
  const jars = first.headers.getSetCookie().map(x => x.split(";")[0]).join("; ");
  assert.match(jars, /vvvion_guest=/);
  assert.match(jars, /__Host-vvvion_mobile_guest=/);
  assert.equal((await fixture.mobileChat(req("guest-start1", { actor:null }))).status, 409);
  const wrong = await fixture.mobileChatStop(req("guest-stop-1", { actor:"bob", body:{chatId:sample.chatId} }));
  assert.equal(wrong.status, 200);
  assert.equal(fixture.actual().request.signal.aborted, false);
  assert.equal(fixture.actual().request.headers.get("cookie"), jars.split("; ").at(-1));
  assert.equal((await fixture.mobileChatStop(req("guest-stop-1",{ actor:null, add:{cookie:jars}, body:{chatId:sample.chatId} }))).status, 200);
  assert.match(await first.text(), /"stopped":true/);
  assert.equal(fixture.actual().request.signal.aborted, true);
  release();
  assert.equal(fixture.requests(), 1);
});

test("mobile chat rejects an invalid origin, missing write key and custom/unsafe modes", async () => {
  const fixture = chatFixture();
  assert.equal((await fixture.mobileChat(req("example-key",{add:{origin:"https://other.invalid"}}))).status, 403);
  assert.equal((await fixture.mobileChat(req("bad"))).status, 400);
  assert.equal((await fixture.mobileChat(req("example-key",{body:{...sample,kind:"custom"}}))).status, 400);
  assert.equal((await fixture.mobileChat(req("example-key",{body:{...sample,mode:"stop"}}))).status, 400);
  assert.equal(fixture.requests(), 0);
});

test("a saved question reaches the model once with its own chat, and pictures need an account", async () => {
  const chat = chatFixture();
  const picture = "data:image/jpeg;base64,/9j/4AAQ";
  const saved = await chat.mobileChat(req("saved-turn-0001", { body: { ...sample, save: true, images: [picture], messageId: "answer-0001" } }));
  assert.match(await saved.text(), /"done":true/);
  const { body } = chat.actual();
  assert.deepEqual(body.track, { chatId: "fixture-chat", messageId: "answer-0001" });
  assert.equal(body.messages[0].content, "alice:answer-0001:1");

  const plain = await chat.mobileChat(req("plain-turn-0001"));
  await plain.text();
  assert.equal(chat.actual().body.track, undefined);

  const before = chat.requests();
  const missing = await chat.mobileChat(req("lost-file-00001", { body: { ...sample, files: ["e9a8316c-57a9-4862-94b2-c79c5cc71683"] } }));
  assert.match(await missing.text(), /Файл не найден/);
  assert.equal(chat.requests(), before);
  for (const bad of [{ images: ["https://example.com/a.jpg"] }, { images: Array(5).fill(picture) }, { files: ["../secret"] }]) {
    assert.equal((await chat.mobileChat(req("bad-turn-00001", { body: { ...sample, ...bad } }))).status, 400);
  }
});
test("a saved turn of an app that shows steps may start a job, a voice turn and an old app may not", async () => {
  const chat = chatFixture();
  const jobs = async (key, more) => { await (await chat.mobileChat(req(key, { body: { ...sample, ...more } }))).text(); const { body } = chat.actual(); return [body.nativeJobs, body.agentTask]; };
  assert.deepEqual(await jobs("jobs-turn-00001", { save: true, trace: true, messageId: "answer-0001" }), [true, undefined]);
  assert.deepEqual(await jobs("jobs-turn-00002", { save: true, trace: true, voice: true, messageId: "answer-0002" }), [undefined, false]);
  assert.deepEqual(await jobs("jobs-turn-00003", { save: true, messageId: "answer-0003" }), [undefined, undefined]);
  assert.deepEqual(await jobs("jobs-turn-00004", { trace: true }), [undefined, undefined]);
});
test("the settings of the native chat reach the model, and only an account gets pictures and jobs", async () => {
  const chat = chatFixture();
  await (await chat.mobileChat(req("modes-turn-0001", { body: { ...sample, format: "job", reasoning: "high", persona: "lawyer", ask: true, webSearch: true } }))).text();
  const { body } = chat.actual();
  assert.deepEqual([body.mode, body.agentTask, body.reasoningChoice, body.personaId, body.toolNote, body.webSearch], ["chat", true, "high", "lawyer", "ask-note", true]);
  await (await chat.mobileChat(req("modes-turn-0002", { body: { ...sample, format: "image", imageModel: "painter" } }))).text();
  assert.deepEqual([chat.actual().body.mode, chat.actual().body.imageModel, chat.actual().body.toolNote], ["image", "painter", undefined]);
  for (const bad of [{ format: "stop" }, { reasoning: "huge" }, { persona: "../x" }, { imageModel: 5 }])
    assert.equal((await chat.mobileChat(req("bad-modes-0001", { body: { ...sample, ...bad } }))).status, 400);
});
