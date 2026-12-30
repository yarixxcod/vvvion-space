import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import * as researchDelivery from "../src/lib/ai/research-delivery.ts";

function load(path, imports = {}, extra = "") {
  const js = ts.transpileModule(readFileSync(path, "utf8") + extra, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", js)(name => imports[name] || {}, mod, mod.exports);
  return mod.exports;
}
const question = load("src/lib/ai/question-like.ts");
const reactionStream = load("src/lib/ai/model-reaction-stream.ts", { "./question-like": question });
const saved = [];
const synthesized = [];
const generatedVoice = { name: "voice.ogg", id: "test-voice", kind: "audio", mime: "audio/ogg", size: 123, url: "/api/disk/fixturevoice0123456789" };
let voiceFails = false;
const proxy = load("src/lib/ai/proxy.server.ts", {
  "@/lib/ai/question-like": question,
  "@/lib/ai/research-delivery": researchDelivery,
  "@/lib/ai/model-reaction-stream": reactionStream,
  "@/lib/ai/turn-evidence": load("src/lib/ai/turn-evidence.ts"),
  "@/lib/ai/reasoning": load("src/lib/ai/reasoning.ts"),
  "@/lib/ai/chat-response-failure": load("src/lib/ai/chat-response-failure.ts"),
  "@/lib/ai/reply-limit": load("src/lib/ai/reply-limit.ts"),
  "@/lib/stickers": load("src/lib/stickers.ts"),
  "@/lib/ai/api-error": { readApiFailure: json => json.error?.message },
  "@/lib/ai/provider-usage": { parseProviderUsage: () => undefined },
  "@/lib/ai/voice-reply.server": { makeVoiceReply: async (user, text, tone) => {
    synthesized.push({ user, text: text.trim(), tone });
    if (voiceFails) throw Error("TTS offline");
    return generatedVoice;
  } },
  "@/lib/ai/cloud": { finishCloudReply: async (_u, _c, _a, patch) => { saved.push(patch); } },
}, "\nexport {holdStream, blankSink, rememberStop};");

const track = { chatId: "test-chat-id", messageId: "test-reply-id" };
const actor = "test-user-id";
const raw = (text, terminal) => new Response(
  [...text].map(content => "data: " + JSON.stringify({ choices: [{ delta: { content } }] }) + "\n\n").join("") + terminal,
).body;
async function response(sink, source, { abort = false, stopped = false, voice = false } = {}) {
  saved.splice(0);
  const waits = [];
  const request = new Request("http://localhost/api/chat");
  request.waitUntil = work => waits.push(work);
  const control = new AbortController();
  if (abort) control.abort();
  if (stopped) proxy.rememberStop(actor, track.chatId);
  const stream = proxy.holdStream(source, request, actor, track, sink, { reactionSignal: control.signal, voiceReplies: voice });
  const text = await new Response(stream).text();
  await Promise.all(waits);
  return { text, patch: saved.at(-1) };
}

test("true streaming reply emits one clean terminal reaction and persists it in the same user reply", async () => {
  const sink = proxy.blankSink();
  const upstream = raw("Результат.\n\n[[reaction:thumbs]]", "data: [DONE]\n\n");
  const result = await response(sink, proxy.normalizeSse(upstream, "", undefined, sink));
  assert.match(result.text, /event: reaction\ndata: \{"reaction":"thumbs"\}\n\nevent: done/);
  assert.doesNotMatch(result.text, /\[\[|reaction:t/);
  assert.equal(result.patch.modelReaction, "thumbs");
  assert.equal(result.patch.content, "Результат.");
});

test("buffered agent/text fallback publishes model choice without showing the marker", async () => {
  const sink = proxy.blankSink();
  const result = await response(sink, proxy.streamFromText("Analysis\n\n[[reaction:sparkles]]", undefined, "", sink));
  assert.match(result.text, /event: reaction\ndata: \{"reaction":"sparkles"\}/);
  assert.doesNotMatch(result.text, /\[\[/);
  assert.equal(result.patch.modelReaction, "sparkles");
  assert.equal(result.patch.content, "Analysis");
});

test("refuses synthetic reactions, failed/partial/truncated/aborted replies or markers before tool output", async () => {
  const input = "Answer\n[[reaction:wow]]";
  const done = "data: [DONE]\n\n";
  const length = 'data: {"choices":[{"finish_reason":"length"}]}\n\n' + done;
  const stages = [
    [input, "", {}],
    [input, length, {}],
    [input, 'data: {"choices":[{"finish_reason":"content_filter"}]}\n\n' + done, {}],
    [input, 'data: {"error":{"message":"fixture"}}\n\n' + done, {}],
    [input, done, { abort: true, stopped: true }],
    ["Answer only.", done, {}],
    [input + "\nMore text.", done, {}],
  ];
  for (const [body, terminal, options] of stages) {
    const sink = proxy.blankSink();
    const result = await response(sink, proxy.normalizeSse(raw(body, terminal), "", undefined, sink), options);
    assert.doesNotMatch(result.text, /\[\[|event: reaction/);
    assert.equal(result.patch?.modelReaction, undefined);
    assert.doesNotMatch(result.patch?.content ?? "", /\[\[/);
  }
});


test("reasoning-only completion emits an explicit empty error and no reaction", async () => {
  const sink = proxy.blankSink();
  const upstream = new Response('data: {"choices":[{"delta":{"reasoning_content":"fixture"}}]}\n\ndata: [DONE]\n\n').body;
  const result = await response(sink, proxy.normalizeSse(upstream, "", undefined, sink));
  assert.match(result.text, /event: error[\s\S]*"kind":"empty"/);
  assert.doesNotMatch(result.text, /event: reaction/);
  assert.equal(result.patch.discardEmpty, true);
});

test("explicit provider moderation is the terminal result, never classified as overload", async () => {
  const sink = proxy.blankSink();
  const upstream = new Response('data: {"choices":[{"finish_reason":"content_filter"}]}\n\ndata: [DONE]\n\n').body;
  const result = await response(sink, proxy.normalizeSse(upstream, "", undefined, sink));
  assert.match(result.text, /event: error[\s\S]*"terminal":true/);
  assert.doesNotMatch(result.text, /"kind":/);
  assert.equal(result.patch.discardEmpty, false);
});

test("the terminal provider sentinel closes promptly even when the upstream connection stays open", async () => {
  const sink = proxy.blankSink();
  let cancelled = false;
  const upstream = new ReadableStream({
    start(controller) { controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"ok"}}]}\n\ndata: [DONE]\n\n')); },
    cancel() { cancelled = true; },
  });
  const timeout = AbortSignal.timeout(2_000);
  const output = await new Response(proxy.normalizeSse(upstream, "", undefined, sink)).text();
  assert.equal(timeout.aborted, false);
  assert.match(output, /event: done/);
  assert.equal(cancelled, true);
});


test("context-selected voice streams visible text, only then emits audio before done and persists it for the signed-in owner", async () => {
  synthesized.length = 0;
  const sink = proxy.blankSink();
  const upstream = raw("Поздравляю! Это отличная новость.\n[[voice:cheerful]]", "data: [DONE]\n\n");
  const result = await response(sink, proxy.normalizeSse(upstream, "", undefined, sink), { voice: true });
  assert.doesNotMatch(result.text, /\[\[voice/);
  assert.match(result.text, /event: delta[\s\S]+event: voice[\s\S]+event: done/);
  assert.deepEqual(result.patch.files, [generatedVoice]);
  assert.deepEqual(synthesized, [{ user: actor, text: "Поздравляю! Это отличная новость.", tone: "cheerful" }]);
});

test("a reply that opens with a voice marker arrives as a voice message without flashing its text", async () => {
  synthesized.length = 0;
  const sink = proxy.blankSink();
  const upstream = raw("[[voice:warm]]\nДоброе утро! Рад тебя слышать.", "data: [DONE]\n\n");
  const result = await response(sink, proxy.normalizeSse(upstream, "", undefined, sink), { voice: true });
  assert.doesNotMatch(result.text, /\[\[voice/);
  assert.match(result.text, /^event: voicing[\s\S]+event: voice\n[\s\S]+event: delta[\s\S]+event: done/);
  assert.equal(result.patch.content, "Доброе утро! Рад тебя слышать.");
  assert.deepEqual(result.patch.files, [generatedVoice]);
  assert.deepEqual(synthesized, [{ user: actor, text: "Доброе утро! Рад тебя слышать.", tone: "warm" }]);
});

test("a held voice reply becomes ordinary text when it is long, failed or not a voice at all", async () => {
  const done = "data: [DONE]\n\n";
  const long = "Длинный ответ. ".repeat(40).trim();
  for (const [body, expected] of [["[[voice:warm]]\n" + long, long], ["[[voice:fake]]\nОтвет.", "Ответ."], ["[[вики]] это ссылка", "[[вики]] это ссылка"], ["[", "["]]) {
    const sink = proxy.blankSink();
    const result = await response(sink, proxy.normalizeSse(raw(body, done), "", undefined, sink), { voice: true });
    const text = [...result.text.matchAll(/event: delta\ndata: (.*)/g)].map((m) => JSON.parse(m[1]).text).join("");
    assert.equal(text.trim(), expected);
    assert.equal(result.patch.content, expected);
  }
  voiceFails = true;
  try {
    const sink = proxy.blankSink();
    const result = await response(sink, proxy.normalizeSse(raw("[[voice:warm]]\nПривет!", done), "", undefined, sink), { voice: true });
    assert.match(result.text, /event: delta\ndata: .*Привет![\s\S]+event: done/);
    assert.doesNotMatch(result.text, /event: voice\n/);
  } finally { voiceFails = false; }
});

test("voice is opt-in and never generated for partial, repeated, stopped, invalid or truncated markers", async () => {
  synthesized.length = 0;
  const done = "data: [DONE]\n\n";
  for (const [body, terminal, options] of [
    ["Answer.\n[[voice:warm]]", done, { voice: false }],
    ["Answer.\n[[voice:warm]]", done, { voice: true, abort: true, stopped: true }],
    ["Answer.\n[[voice:warm]]", "", { voice: true }],
    ["Answer.\n[[voice:fake]]", done, { voice: true }],
    ["Answer.\n[[voice:warm]]\n[[reaction:wow]]", done, { voice: true }],
    ["Answer.\n[[voice:warm]]", 'data: {"choices":[{"finish_reason":"length"}]}\n\n' + done, { voice: true }],
    ["Answer.\n[[voice:warm]]\nMore text.", done, { voice: true }],
  ]) {
    const sink = proxy.blankSink();
    const result = await response(sink, proxy.normalizeSse(raw(body, terminal), "", undefined, sink), options);
    assert.doesNotMatch(result.text, /event: voice|\[\[voice/);
    assert.equal(result.patch?.files, undefined);
  }
  assert.deepEqual(synthesized, []);
});

test("unavailable synthesis leaves successful textual answer and terminal event", async () => {
  voiceFails = true;
  try {
    const sink = proxy.blankSink();
    const result = await response(sink, proxy.streamFromText("Классно!\n[[voice:warm]]", undefined, "", sink), { voice: true });
    assert.match(result.text, /Классно/);
    assert.match(result.text, /event: done/);
    assert.doesNotMatch(result.text, /event: voice|event: error|\[\[voice/);
    assert.equal(result.patch.content, "Классно!");
    assert.equal(result.patch.files, undefined);
  } finally { voiceFails = false; }
});
