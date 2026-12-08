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
const proxy = load("src/lib/ai/proxy.server.ts", {
  "@/lib/ai/question-like": question,
  "@/lib/ai/research-delivery": researchDelivery,
  "@/lib/ai/model-reaction-stream": reactionStream,
  "@/lib/ai/reasoning": load("src/lib/ai/reasoning.ts"),
  "@/lib/ai/reply-limit": load("src/lib/ai/reply-limit.ts"),
  "@/lib/stickers": load("src/lib/stickers.ts"),
  "@/lib/ai/api-error": { readApiFailure: json => json.error?.message },
  "@/lib/ai/provider-usage": { parseProviderUsage: () => undefined },
  "@/lib/ai/cloud": { finishCloudReply: async (_u, _c, _a, patch) => { saved.push(patch); } },
  "@vercel/functions": { waitUntil: () => {} },
}, "\nexport {holdStream, blankSink, rememberStop};");

const track = { chatId: "test-chat-id", messageId: "test-reply-id" };
const actor = "test-user-id";
const raw = (text, terminal) => new Response(
  [...text].map(content => "data: " + JSON.stringify({ choices: [{ delta: { content } }] }) + "\n\n").join("") + terminal,
).body;
async function response(sink, source, { abort = false, stopped = false } = {}) {
  saved.splice(0);
  const waits = [];
  const request = new Request("http://localhost/api/chat");
  request.waitUntil = work => waits.push(work);
  const control = new AbortController();
  if (abort) control.abort();
  if (stopped) proxy.rememberStop(actor, track.chatId);
  const stream = proxy.holdStream(source, request, actor, track, sink, { reactionSignal: control.signal });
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
