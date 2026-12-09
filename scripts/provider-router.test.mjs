import test from "node:test";
import assert from "node:assert/strict";
import { createProviderRouter, providerSlotWait, recoverChatStream, rejectsNativeTools, plainToolPayload, parseRetryAfter } from "../src/lib/ai/provider-router.ts";
import { plainAgentReply, parseToolArguments, embeddedToolCalls, toolCallsFromMessage } from "../src/lib/ai/agent-loop.ts";
const targets = [0, 1, 2].map((i) => ({
  url: String(i),
  headers: new Headers(),
  secret: `key${i}`,
  model: `model${i}`,
}));
const ok = (text = "ok") => ({
  failed: false,
  response: Response.json({ choices: [{ message: { content: text } }] }),
});
const fail = () => ({
  failed: true,
  response: Response.json({ message: "Unavailable" }, { status: 503 }),
});

test("primary always wins; a new user turn resets priority", async () => {
  const used = [];
  const send = async (url) => {
    used.push(url);
    return ok();
  };
  await createProviderRouter(targets, send, new AbortController().signal).send({ model: "alias" });
  await createProviderRouter(targets, send, new AbortController().signal).send({ model: "alias" });
  assert.deepEqual(used, ["0", "0"]);
});
test("agent resumes with the same history and skips only providers that failed this turn", async () => {
  const used = [];
  const send = async (url, _h, payload) => {
    used.push([url, payload]);
    return url === "0" ? fail() : ok();
  };
  const router = createProviderRouter(targets, send, new AbortController().signal);
  const messages = [{ role: "user", content: "create a folder" }];
  await router.send({ messages });
  messages.push({ role: "tool", content: "folder-created" });
  await router.send({ messages });
  assert.deepEqual(
    used.map((x) => x[0]),
    ["0", "1", "1"],
  );
  assert.equal(used.at(-1)[1].messages.at(-1).content, "folder-created");
  assert.equal(used.at(-1)[1].model, "model1");
});
test("HTTP 200 errors and empty answers trigger the next provider", async () => {
  for (const body of [
    { error: { message: "bad" } },
    { choices: [] },
    { choices: [{ message: { content: "" } }] },
    { choices: [{ message: { content: "  ", reasoning_content: "Inner reasoning only" } }] },
  ]) {
    const used = [];
    await createProviderRouter(
      targets,
      async (url) => {
        used.push(url);
        return url === "0" ? { failed: false, response: Response.json(body) } : ok();
      },
      new AbortController().signal,
    ).send({});
    assert.deepEqual(used, ["0", "1"]);
  }
});
test("SSE errors and empty role-only streams fail over before visible output", async () => {
  for (const body of [
    'data: {"error":{"message":"bad"}}\n\n',
    'data: {"choices":[{"delta":{"role":"assistant"}}]}\n\ndata: [DONE]\n\n',
  ]) {
    const used = [];
    const response = await createProviderRouter(
      targets,
      async (url) => {
        used.push(url);
        return url === "0"
          ? {
              failed: false,
              response: new Response(body, { headers: { "content-type": "text/event-stream" } }),
            }
          : ok();
      },
      new AbortController().signal,
    ).send({ stream: true });
    assert.deepEqual(used, ["0", "1"]);
    assert.equal(response.failed, false);
  }
});
test("a valid stream is not mixed with a second provider", async () => {
  const body =
    'data: {"choices":[{"delta":{"role":"assistant"}}]}\n\ndata: {"choices":[{"delta":{"content":"Hello"}}]}\n\ndata: [DONE]\n\n';
  let count = 0;
  const result = await createProviderRouter(
    targets,
    async () => {
      count++;
      return {
        failed: false,
        response: new Response(body, { headers: { "content-type": "text/event-stream" } }),
      };
    },
    new AbortController().signal,
  ).send({ stream: true });
  assert.equal(await result.response.text(), body);
  assert.equal(count, 1);
});
test("models without tools use JSON on the primary, then normal text receives flattened results", async () => {
  const calls = [];
  const router = createProviderRouter(
    targets,
    async (url, _h, payload) => {
      calls.push([url, payload]);
      return payload.tools
        ? {
            failed: true,
            response: Response.json({ message: "tools unsupported" }, { status: 400 }),
          }
        : ok('{"tool":"my_folders","arguments":{}}');
    },
    new AbortController().signal,
  );
  const result = await router.send({
    messages: [{ role: "user", content: "show folders" }],
    tools: [{ type: "function", function: { name: "my_folders" } }],
    tool_choice: "auto",
  });
  assert.equal(result.plainTools, true);
  assert.deepEqual(
    calls.map((x) => x[0]),
    ["0", "0"],
  );
  assert.equal(calls[1][1].tools, undefined);
  await router.send({ messages: [{ role: "tool", tool_call_id: "1", content: "result" }] });
  assert.equal(calls.at(-1)[1].messages[0].role, "user");
});
test("timeouts advance priority; caller cancellation never starts a fallback", async () => {
  const used = [];
  const send = async (url, _h, _p, signal) => {
    used.push(url);
    if (url === "0")
      await new Promise((_, reject) =>
        signal.addEventListener("abort", () => reject(signal.reason), { once: true }),
      );
    return ok();
  };
  await createProviderRouter(targets, send, new AbortController().signal, 10).send({});
  assert.deepEqual(used, ["0", "1"]);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(() => createProviderRouter(targets, send, controller.signal).send({}), {
    name: "AbortError",
  });
  assert.deepEqual(used, ["0", "1"]);
});
test("weak-model JSON parser accepts only explicit action objects and rejects malformed arguments", () => {
  assert.equal(plainAgentReply("I will save it"), null);
  assert.equal(
    plainAgentReply('```json\n{"tool":"my_files","arguments":{}}\n```').call.name,
    "my_files",
  );
  assert.equal(plainAgentReply('{"answer":"Done"}').answer, "Done");
  assert.equal(parseToolArguments("["), null);
  assert.equal(parseToolArguments("[]"), null);
  assert.equal(
    plainAgentReply('Сейчас сохраню.\n{"tool":"save_my_text","arguments":{"name":"a.txt","text":"x"}}')
      .call.name,
    "save_my_text",
  );
  const tagged = embeddedToolCalls('<tool_call>{"name":"save_my_text","arguments":{"name":"a.md","text":"x"}}</tool_call>');
  assert.equal(tagged[0].name, "save_my_text");
  assert.equal(JSON.parse(tagged[0].args).text, "x");
  const xml = embeddedToolCalls("<tool_call>\n<function=create_my_folder>\n<parameter=name>\nПланы\n</parameter>\n<parameter=storage>\ndisk\n</parameter>\n</function>\n</tool_call>");
  assert.equal(xml[0].name, "create_my_folder");
  assert.equal(JSON.parse(xml[0].args).storage, "disk");
  assert.equal(embeddedToolCalls("Просто расскажу, без вызова.").length, 0);
  const legacy = toolCallsFromMessage({ function_call: { name: "my_files", arguments: {} } });
  assert.equal(legacy[0].name, "my_files");
  const flat = toolCallsFromMessage({ tool_calls: [{ id: "call_1", name: "my_folders", arguments: "{\"storage\":\"disk\"}" }] });
  assert.equal(flat[0].id, "call_1");
  assert.equal(flat[0].name, "my_folders");
});

test("soft HTTP 503 is retried on the next send; 401 is not, even after a soft reset", async () => {
  const softUsed = [];
  const soft = createProviderRouter(
    targets,
    async (url) => {
      softUsed.push(url);
      return fail();
    },
    new AbortController().signal,
  );
  await soft.send({});
  await soft.send({});
  assert.deepEqual(softUsed, ["0", "1", "2", "0", "1", "2"]);
  await soft.send({});
  assert.deepEqual(softUsed, ["0", "1", "2", "0", "1", "2"]);
  soft.clearSoftFailures();
  await soft.send({});
  assert.deepEqual(softUsed, ["0", "1", "2", "0", "1", "2", "0", "1", "2"]);

  const hardUsed = [];
  const hard = createProviderRouter(
    targets,
    async (url) => {
      hardUsed.push(url);
      return url === "0"
        ? { failed: true, response: Response.json({ message: "denied" }, { status: 401 }) }
        : ok();
    },
    new AbortController().signal,
  );
  await hard.send({});
  await hard.send({});
  hard.clearSoftFailures();
  await hard.send({});
  assert.deepEqual(hardUsed, ["0", "1", "1", "1"]);
});

test("slot wait stays short without tools and splits the long budget across backups", () => {
  assert.equal(providerSlotWait({ timeoutMs: 25_000, long: false, ahead: 3, elapsedMs: 0 }), 25_000);
  assert.equal(providerSlotWait({ timeoutMs: 25_000, long: true, ahead: 3, elapsedMs: 0 }), 45_000);
  assert.equal(providerSlotWait({ timeoutMs: 25_000, long: true, ahead: 1, elapsedMs: 0 }), 110_000);
  assert.equal(providerSlotWait({ timeoutMs: 25_000, long: true, ahead: 2, elapsedMs: 180_000 }), 20_000);
  assert.equal(providerSlotWait({ timeoutMs: 25_000, long: true, ahead: 1, elapsedMs: 200_000 }), 0);
});

test("a stream that dies before visible text still moves to the next slot", async () => {
  const used = [];
  const result = await createProviderRouter(
    targets,
    async (url) => {
      used.push(url);
      return url === "0"
        ? {
            failed: false,
            response: new Response('data: {"choices":[{"delta":{"content":""}}]}\n\ndata: [DONE]\n\n', {
              headers: { "content-type": "text/event-stream" },
            }),
          }
        : ok("дальше");
    },
    new AbortController().signal,
  ).send({ stream: true });
  assert.deepEqual(used, ["0", "1"]);
  assert.equal(result.failed, false);
});

test("visible text is kept and a later provider continues; the error appears only if nobody can", async () => {
  const stream = (parts) =>
    new ReadableStream({
      start(controller) {
        for (const part of parts) controller.enqueue(new TextEncoder().encode(part));
        controller.close();
      },
    });
  const dead = recoverChatStream(
    stream(['event: delta\ndata: {"text":"Кусок"}\n\n', 'event: error\ndata: {"message":"down"}\n\n']),
    async () => null,
    new AbortController().signal,
  );
  const text = await new Response(dead).text();
  assert.ok(text.includes("Кусок"));
  assert.ok(text.includes("event: error"));
  assert.ok(text.includes("Ответ прервался"));
});

test('a provider error after visible text continues once without exposing an intermediate error', async()=>{
  const stream=(parts)=>new ReadableStream({start(controller){for(const part of parts)controller.enqueue(new TextEncoder().encode(part));controller.close();}});
  let resumed=0;
  const result=recoverChatStream(stream(['event: delta\ndata: {"text":"Начало"}\n\n','event: error\ndata: {"message":"provider"}\n\n','event: done\ndata: {}\n\n']),async()=>{resumed++;return stream(['event: delta\ndata: {"text":" продолжение"}\n\n','event: done\ndata: {}\n\n']);},new AbortController().signal);
  const text=await new Response(result).text();assert.equal(resumed,1);assert.ok(text.includes('Начало'));assert.ok(text.includes('продолжение'));assert.equal(text.includes('event: error'),false);assert.equal(text.match(/event: done/g).length,1);
});

test('safe user-facing error text does not hide the native-tools capability signal',async()=>{
 const used=[];
 const result=await createProviderRouter(targets,async(url,_h,payload)=>{used.push(url);return payload.tools?{failed:true,unsupportedTools:true,response:Response.json({message:'Провайдер отклонил запрос.'},{status:422})}:ok('{"answer":"Готово"}');},new AbortController().signal).send({tools:[{type:'function',function:{name:'my_files'}}],messages:[]});
 assert.equal(result.plainTools,true);assert.deepEqual(used,['0','0']);
});

test("native tool downgrade is limited to an explicit capability rejection", async () => {
  assert.equal(rejectsNativeTools(400, "This model does not support tool calling"), true);
  assert.equal(rejectsNativeTools(422, JSON.stringify({ error: { code: "unsupported_parameter", param: "tools" } })), true);
  assert.equal(rejectsNativeTools(404, "This model does not support tool calling"), false);
  assert.equal(rejectsNativeTools(400, "Invalid schema for function x: expected additionalProperties"), false);
  assert.equal(rejectsNativeTools(422, "Unexpected field: temperature"), false);
  const used = [];
  const router = createProviderRouter(targets.slice(0, 2), async (url, _headers, body) => {
    used.push([url, Array.isArray(body.tools)]);
    return url === "0" ? { failed: true, response: Response.json({ error: { message: "Invalid schema for function x" } }, { status: 400 }) } : ok();
  }, new AbortController().signal);
  await router.send({ tools: [] });
  assert.deepEqual(used, [["0", true], ["1", true]]);
});

test("opted-out or downgraded tool streams use the JSON wire; closeout never invites another call", async () => {
  const parsed = plainToolPayload({ stream: true, stream_options: { include_usage: true }, tools: [], messages: [{ role: "system", content: "x".repeat(40_000) }] });
  assert.equal(parsed.stream, false);
  assert.equal("stream_options" in parsed, false);
  assert.match(parsed.messages[0].content, /Инструменты работают через JSON/);
  const closing = plainToolPayload({ stream: true, tools: [], tool_choice: "none", messages: [] });
  assert.equal(closing.stream, true);
  assert.match(closing.messages[0].content, /Не вызывай инструменты/);
  const router = createProviderRouter(targets.slice(0, 1), async (_url, _headers, body) => {
    assert.equal(body.stream, false);
    assert.equal("tools" in body, false);
    return ok();
  }, new AbortController().signal, undefined, { nativeTools: false });
  assert.equal((await router.send({ stream: true, tools: [] })).plainTools, true);
});

test("Retry-After accepts seconds or an HTTP date and does not hold up a healthy fallback", async () => {
  assert.equal(parseRetryAfter("2"), 2_000);
  assert.equal(parseRetryAfter("9999999"), 86_400_000);
  const now = Date.UTC(2026, 11, 7);
  assert.equal(parseRetryAfter(new Date(now + 1_000).toUTCString(), now), 1_000);
  assert.equal(parseRetryAfter("1.5"), undefined);
  const used = [];
  const limited = () => ({ failed: true, response: Response.json({ message: "slow down" }, { status: 429, headers: { "Retry-After": "60" } }) });
  const router = createProviderRouter(targets.slice(0, 2), async (url) => {
    used.push(url);
    return url === "0" ? limited() : ok();
  }, new AbortController().signal);
  await router.send({});
  router.clearSoftFailures();
  await router.send({});
  assert.deepEqual(used, ["0", "1", "1"]);
  let tries = 0;
  const one = createProviderRouter(targets.slice(0, 1), async () => { tries++; return limited(); }, new AbortController().signal);
  const failure = await one.send({});
  assert.equal(failure.response.status, 429);
  assert.equal(tries, 1);
});

test("short single-slot backoff responds to cancellation", async () => {
  let tries = 0;
  const controller = new AbortController();
  const one = createProviderRouter(targets.slice(0, 1), async () => {
    tries++;
    setTimeout(() => controller.abort(), 10);
    return { failed: true, response: Response.json({ message: "slow down" }, { status: 429 }) };
  }, controller.signal);
  await assert.rejects(one.send({}), { name: "AbortError" });
  assert.equal(tries, 1);
});

test("reasoning without tools gets longer startup time, plain chat retains the short timeout", async () => {
  const send = async (_url, _headers, _body, signal) => {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, 12);
      signal.addEventListener("abort", () => { clearTimeout(timer); reject(signal.reason); }, { once: true });
    });
    return ok();
  };
  const targetsOne = targets.slice(0, 1);
  const ordinary = createProviderRouter(targetsOne, send, new AbortController().signal, 2);
  assert.equal((await ordinary.send({ stream: true })).failed, true);
  const reasoning = createProviderRouter(targetsOne, send, new AbortController().signal, 2, { reasoning: true });
  assert.equal((await reasoning.send({ stream: true })).failed, false);
});

test("explicit provider blocks do not switch providers and do not appear transient", async () => {
  for (const response of [
    Response.json({ choices: [{ finish_reason: "content_filter", message: { content: "" } }] }),
    Response.json({ choices: [{ message: { refusal: "not available" } }] }),
    new Response('data: {"choices":[{"finish_reason":"content_filter"}]}\n\ndata: [DONE]\n\n',
      { headers: { "content-type": "text/event-stream" } }),
  ]) {
    let calls = 0;
    const result = await createProviderRouter(targets, async () => {
      calls++;
      return { failed: false, response };
    }, new AbortController().signal).send({});
    assert.equal(calls, 1);
    assert.equal(result.failed, true);
    assert.equal(result.blocked, true);
    assert.equal(result.failureKind, undefined);
  }
});

test("transactional stream recovery is bounded to one continuation and honors terminal error", async () => {
  const frame = (payload) => new Response(`event: error\ndata: ${JSON.stringify(payload)}\n\n`).body;
  let recoveries = 0;
  let final;
  const signal = new AbortController().signal;
  const response = recoverChatStream(frame({ kind: "empty" }), async () => {
    recoveries++;
    return frame({ kind: "empty" });
  }, signal, undefined, failure => { final = failure; });
  assert.match(await new Response(response).text(), /"kind":"empty"/);
  assert.equal(recoveries, 1);
  assert.equal(final.kind, "empty");
  const blocked = recoverChatStream(frame({ message: "blocked", terminal: true }), async () => { recoveries++; return null; }, signal);
  assert.match(await new Response(blocked).text(), /"message":"blocked"/);
  assert.equal(recoveries, 1);
});
