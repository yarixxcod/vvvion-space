import test from "node:test";
import assert from "node:assert/strict";
import { readNativeAgentRound, runAgentLoop, toolCallsFromMessage } from "../src/lib/ai/agent-loop.ts";

const signal = AbortSignal.timeout(1000);
const packet = (delta, finish_reason = null) => ({ choices: [{ index: 0, delta, finish_reason }] });
const tool = (index, args, rest = {}) => ({ index, function: { arguments: args, ...rest.function }, ...Object.fromEntries(Object.entries(rest).filter(([key]) => key !== "function")) });
const sse = (value) => "data: " + (value === "[DONE]" ? value : JSON.stringify(value)) + "\r\n\r\n";
const json = (text, usage = {}) => Response.json({ choices: [{ message: { content: text }, finish_reason: "stop" }], usage });
function streaming(...items) {
  const source = new TextEncoder().encode(items.map(sse).join(""));
  return new Response(new ReadableStream({
    start(controller) {
      for (let n = 0; n < source.length; n += 7) controller.enqueue(source.slice(n, n + 7));
      controller.close();
    },
  }), { headers: { "content-type": "text/event-stream" } });
}
const base = {
  wire: [{ role: "user", content: "Question" }],
  payload: { stream: false },
  signal,
  split: ({ choices: [{ message }] }) => ({ text: message.content || "", reason: message.reasoning_content || "" }),
  calls: ({ choices: [{ message }] }) => toolCallsFromMessage(message),
  usage: (usage) => usage,
  hasChanges: () => false,
  streamFirstRound: true,
};
const one = (args = "{}") => packet({ tool_calls: [tool(0, args, { id: "call_1", type: "function", function: { name: "m0_example" } })] });

test("reassembles split UTF-8, CRLF, interleaved tools and verbatim thinking", async () => {
  const result = await readNativeAgentRound(streaming(
    packet({ reasoning_content: " Точное\n" }),
    packet({ tool_calls: [
      tool(1, '{"n":', { id: "call_b", function: { name: "m0_second" } }),
      tool(0, '{"text":"', { id: "call_a", type: "function", function: { name: "m0_first" } }),
    ] }),
    packet({ reasoning_content: "рассуждение ", tool_calls: [tool(0, 'Привет"}'), tool(1, "1}")] }),
    packet({}, "tool_calls"),
    { choices: [], usage: { total_tokens: 32, cached_tokens: 4 } },
    "[DONE]",
  ), signal);
  assert.deepEqual(result.calls, [
    { id: "call_a", name: "m0_first", args: '{"text":"Привет"}' },
    { id: "call_b", name: "m0_second", args: '{"n":1}' },
  ]);
  assert.equal(result.parsed.choices[0].message.reasoning_content, " Точное\nрассуждение ");
  assert.deepEqual(result.parsed.usage, { total_tokens: 32, cached_tokens: 4 });
});

test("truncated, malformed, duplicate-ID and nonterminal tool batches fail closed", async () => {
  for (const frames of [
    [one(), "[DONE]"],
    [one(), packet({}, "length"), "[DONE]"],
    [one('{"broken":'), packet({}, "tool_calls"), "[DONE]"],
    [one(), packet({ tool_calls: [tool(1, "{}", { id: "call_1", function: { name: "m0_two" } })] }), packet({}, "tool_calls")],
    [one(), packet({}, "stop")],
    [one(), packet({}, "tool_calls"), { error: { message: "failure" } }],
  ]) await assert.rejects(readNativeAgentRound(streaming(...frames), signal), /agent/);
});

test("invalid first-round carrier safely falls back without invoking anything", async () => {
  const attempted = [], called = [];
  let invalid = 0;
  const result = await runAgentLoop({
    ...base, wire: [...base.wire],
    send: async ({ stream }) => {
      attempted.push(stream);
      return { failed: false, response: stream ? streaming(one(), "[DONE]") : json("Fallback") };
    },
    invoke: async (name) => { called.push(name); return "{}"; },
    onInvalidStream: () => invalid++,
  });
  assert.equal(result.text, "Fallback");
  assert.deepEqual(attempted, [true, false]);
  assert.deepEqual(called, []);
  assert.equal(invalid, 1);
});

test("once a preview is visible, failure is not retried and ambiguous calls do not execute", async () => {
  const attempted = [], called = [], deltas = [];
  const result = await runAgentLoop({
    ...base, wire: [...base.wire],
    send: async ({ stream }) => {
      attempted.push(stream);
      return { failed: false, response: streaming(packet({ content: "A useful short prefix." }), one(), "[DONE]") };
    },
    invoke: async (name) => { called.push(name); return "{}"; },
    onTextDelta: (text) => deltas.push(text),
  });
  assert.deepEqual(attempted, [true]);
  assert.deepEqual(called, []);
  assert.ok(deltas.join("").length);
  assert.equal(result.text, deltas.join(""));
  assert.equal(result.streamedTextLength, result.text.length);
  assert.equal(result.truncated, true);
});

test("exact tool reasoning is replayed and identical external call arguments execute at most once", async () => {
  let step = 0, invoked = 0;
  const result = await runAgentLoop({
    ...base, wire: [...base.wire],
    send: async ({ stream, messages }) => {
      const round = step++;
      if (round >= 1) {
        assert.equal(stream, false);
        assert.equal(messages.find((item) => item.role === "assistant").reasoning_content, "  think exactly\n");
      }
      return {
        failed: false,
        response: round === 0 ? streaming(packet({ reasoning_content: "  think exactly\n" }), one('{"b":1,"a":0}'), packet({}, "tool_calls"), "[DONE]")
          : round === 1 ? Response.json({ choices: [{ finish_reason: "tool_calls", message: { tool_calls: [{ id: "call_2", function: { name: "m0_example", arguments: '{"a":0,"b":1}' } }] } }] })
          : json("Answer", { cached_tokens: 22, total_tokens: 100 }),
      };
    },
    invoke: async () => { invoked++; return "{}"; },
    deduplicateTool: () => true,
  });
  assert.equal(invoked, 1);
  assert.equal(result.text, "Answer");
  assert.equal(result.usage.cached_tokens, 22);
});

test("provider budget reserves output and declines another tool round after exhaustion", async () => {
  let round = 0;
  const result = await runAgentLoop({
    ...base, wire: [...base.wire], maxTurnTokens: 300, payload: { stream: false, max_tokens: 16384 },
    send: async (payload) => {
      round++;
      assert.ok(payload.max_tokens <= 300);
      return { failed: false, response: streaming(one(), packet({}, "tool_calls"), { usage: { total_tokens: 300 } }, "[DONE]") };
    },
    invoke: async () => "{}",
  });
  assert.equal(round, 1);
  assert.equal(result.truncated, true);
});

test("a DONE frame can close pure text even without a finish reason, never a tool call", async () => {
  const result = await readNativeAgentRound(streaming(
    packet({ content: "Gateway text" }),
    "[DONE]",
  ), signal);
  assert.equal(result.parsed.choices[0].message.content, "Gateway text");
  assert.deepEqual(result.calls, []);
});

test("client cancellation closes a pending stream and never starts its tool batch", async () => {
  const controller = new AbortController();
  let cancelled = false;
  const response = new Response(new ReadableStream({
    start(stream) {
      stream.enqueue(new TextEncoder().encode(sse(one())));
      setTimeout(() => controller.abort(), 5);
    },
    cancel() { cancelled = true; },
  }), { headers: { "content-type": "text/event-stream" } });
  await assert.rejects(readNativeAgentRound(response, controller.signal), { name: "AbortError" });
  assert.equal(cancelled, true);
});

test("a growing tool receipt reserves model context even without an aggregate cap", async () => {
  let round = 0;
  const result = await runAgentLoop({
    ...base, wire: [...base.wire], contextWindowTokens: 768,
    send: async ({ max_tokens }) => {
      round++;
      assert.ok(max_tokens < 768 - 256);
      return { failed: false, response: streaming(one(), packet({}, "tool_calls"), "[DONE]") };
    },
    invoke: async () => JSON.stringify({ text: "Документ".repeat(500) }),
  });
  assert.equal(round, 1);
  assert.equal(result.truncated, true);
  assert.match(result.text, /Контекст/);
});

test("only a final native model answer is eligible for a reaction", async () => {
  for (const finish_reason of ["stop", "content_filter", "length"]) {
    const result = await runAgentLoop({
      ...base, signal: AbortSignal.timeout(1000), wire: [...base.wire],
      send: async () => ({ failed: false, response: streaming(packet({ content: "Answer\n[[reaction:thumbs]]" }), packet({}, finish_reason), "[DONE]") }),
      invoke: async () => { assert.fail("plain answer must not call a tool"); },
    });
    assert.equal(result.reactionReady, finish_reason === "stop" ? true : undefined);
    assert.equal(Boolean(result.truncated), finish_reason === "length");
  }
});

test("a requested web search repairs a premature refusal, executes exactly once and publishes progress", async () => {
  const invoked = [], progress = [], preview = [];
  let round = 0;
  const answer = await runAgentLoop({
    ...base,
    signal: AbortSignal.timeout(1000),
    wire: [{ role: "system", content: "Trusted instructions" }, { role: "user", content: "Поищи мне таблетки" }],
    expectedTools: ["web_search", "fetch_url"],
    send: async ({ messages }) => {
      if (round++ === 0) return { failed: false, response: streaming(packet({ content: "У меня нет инструмента." }), packet({}, "stop"), "[DONE]") };
      assert.match(messages[0].content, /web_search/);
      return {
        failed: false,
        response: round === 2 ? Response.json({ choices: [{ finish_reason: "tool_calls", message: { tool_calls: [
          { id: "search1", function: { name: "web_search", arguments: '{"query":"аптеки Алматы"}' } },
        ] } }] }) : json("Нашёл проверенный источник."),
      };
    },
    invoke: async (name, args) => { invoked.push([name, args]); return '{"sources":[{"url":"https://example.com"}]}'; },
    onTextDelta: (delta) => preview.push(delta),
    onProgress: (step) => progress.push(step),
  });
  assert.equal(answer.text, "Нашёл проверенный источник.");
  assert.deepEqual(invoked, [["web_search", { query: "аптеки Алматы" }]]);
  assert.deepEqual(preview, []);
  assert.deepEqual(progress.filter(step => step.tool === "web_search").map(step => step.status), ["running", "done"]);
});

test("no fabricated lookup success after repair; genuine clarification can still pass", async () => {
  for (const [prose, attempts, expected] of [
    ["Нашёл, всё готово.", 2, /не воспользовалась/],
    ["В каком городе искать?", 1, /В каком городе/],
  ]) {
    let count = 0;
    const answer = await runAgentLoop({
      ...base,
      signal: AbortSignal.timeout(1000),
      streamFirstRound: false,
      wire: [{ role: "system", content: "Use tools honestly" }, { role: "user", content: "Найди аптеку" }],
      expectedTools: ["web_search"],
      send: async () => { count++; return { failed: false, plainTools: true, response: json(prose) }; },
      invoke: async () => assert.fail("unexpected invocation"),
    });
    assert.equal(count, attempts);
    assert.match(answer.text, expected);
  }
});
