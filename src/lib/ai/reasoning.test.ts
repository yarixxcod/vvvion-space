import assert from "node:assert/strict";
import test from "node:test";
import { ThinkGate, applyChatReasoning, extractPieces, reasoningFields, softenReasoning, thinkKind, reasoningCapability, availableReasoning, effectiveReasoning, wantsThought } from "./reasoning.ts";

test("reasoning_content stays out of the answer", () => {
  const pieces = extractPieces({
    choices: [{ delta: { reasoning_content: "сначала сложу", content: "36" } }],
  });
  assert.equal(pieces.reason, "сначала сложу");
  assert.equal(pieces.text, "36");
});

test("responses reasoning events are traces, not answers", () => {
  const reason = extractPieces({ type: "response.reasoning_summary_text.delta", delta: "шаг" });
  const text = extractPieces({ type: "response.output_text.delta", delta: "готово" });
  assert.equal(reason.reason, "шаг");
  assert.equal(reason.text, "");
  assert.equal(text.text, "готово");
  assert.equal(text.reason, "");
});

test("think tags split across chunks", () => {
  const gate = new ThinkGate();
  const a = gate.push("До <thi");
  const b = gate.push("nk>тихо");
  const c = gate.push("</think>ясно");
  const end = gate.flush();
  assert.equal(a.answer + b.answer + c.answer + end.answer, "До ясно");
  assert.equal(a.reason + b.reason + c.reason + end.reason, "тихо");
});

test("grok cannot take none, and an easy question stays on the lowest effort", () => {
  assert.equal(reasoningFields("grok-4.7", true, "Докажи теорему по шагам").reasoning_effort, "high");
  assert.equal(reasoningFields("grok-4.5", true, "привет").reasoning_effort, "low");
  assert.equal(reasoningFields("grok-4.5", false, "Докажи теорему по шагам").reasoning_effort, "low");
  assert.equal(thinkKind("gpt-4.1"), "never");
  assert.equal(thinkKind("grok-4.5"), "always");
  assert.equal(thinkKind("DeepSeek-4.1-flash"), "switch");
  assert.equal(thinkKind("deepseek-v4.1-flash:free"), "switch");
  assert.equal(thinkKind("grok-4.5", "DeepSeek-4.1-flash"), "always");
  assert.deepEqual(reasoningFields("gpt-4.1", true, "Докажи теорему по шагам"), {});
  assert.deepEqual(reasoningFields("deepseek-chat", false, "почему так").thinking, { type: "disabled" });
  assert.equal(reasoningFields("deepseek-chat", false, "почему так").reasoning_effort, undefined);
  assert.deepEqual(reasoningFields("deepseek-chat", true, "привет").thinking, { type: "enabled" });
  assert.equal(reasoningFields("deepseek-chat", true, "привет").reasoning_effort, "low");
  assert.deepEqual(reasoningFields("deepseek-chat", true, "Сравни два алгоритма и объясни разницу").thinking, { type: "enabled" });
  assert.equal(reasoningFields("deepseek-chat", true, "Сравни два алгоритма и объясни разницу").reasoning_effort, "high");
  assert.equal(reasoningFields("qwen-plus", true, "привет").enable_thinking, true);
  assert.equal(reasoningFields("qwen-plus", false, "почему так").enable_thinking, false);
  assert.equal(wantsThought("ок"), false);
  assert.equal(wantsThought("Напиши функцию groupBy и разбери крайние случаи"), true);
});

test("the catalog alias does not decide the provider switch", () => {
  const easy = applyChatReasoning({ model: "grok-4.3", vvReason: true, vvUser: "привет" }, "deepseek-chat");
  assert.equal("vvReason" in easy, false);
  assert.equal("vvUser" in easy, false);
  assert.deepEqual(easy.thinking, { type: "enabled" });
  assert.equal(easy.reasoning_effort, "low");
  const off = applyChatReasoning(
    { model: "DeepSeek-4.1-flash", vvReason: false, vvUser: "Почему этот алгоритм квадратичный? Объясни по шагам." },
    "deepseek-v4.1-flash:free",
  );
  assert.deepEqual(off.thinking, { type: "disabled" });
  assert.equal("reasoning_effort" in off, false);
  const hinted = applyChatReasoning({ vvReason: false, vvUser: "почему небо голубое?" }, "vendor-id", "DeepSeek-4.1-flash");
  assert.deepEqual(hinted.thinking, { type: "disabled" });
  const grok = applyChatReasoning({ vvReason: false, vvUser: "почему небо голубое?" }, "grok-4.5", "DeepSeek-4.1-flash");
  assert.equal(grok.reasoning_effort, "low");
  assert.equal("thinking" in grok, false);
  const hard = applyChatReasoning(
    { model: "GPT-5.2", vvReason: true, vvUser: "Почему этот алгоритм квадратичный? Объясни по шагам.", tools: [{ type: "function" }] },
    "deepseek-chat",
  );
  assert.equal("thinking" in hard, false);
  assert.equal(Array.isArray(hard.tools), true);
});

test("a rejected none is retried as low, an unknown field is dropped", () => {
  const none = { reasoning_effort: "none" };
  assert.equal(softenReasoning(none, "reasoning_effort must be one of low, medium, high"), true);
  assert.equal(none.reasoning_effort, "low");
  const extra = { reasoning_effort: "high", messages: [] };
  assert.equal(softenReasoning(extra, "unknown parameter reasoning_effort"), true);
  assert.equal("reasoning_effort" in extra, false);
});

test("GPT-OSS advertises three effort levels and never sends none", () => {
  const cap = reasoningCapability("openai/gpt-oss-120b:free");
  assert.deepEqual(availableReasoning(cap), ["auto", "low", "medium", "high"]);
  assert.equal(effectiveReasoning("off", cap), "low");
  assert.deepEqual(reasoningFields("openai/gpt-oss-20b", "off"), { reasoning_effort: "low" });
  assert.deepEqual(reasoningFields("openai/gpt-oss-20b", "auto", "привет"), { reasoning_effort: "low" });
  assert.deepEqual(reasoningFields("openai/gpt-oss-20b", "high", "привет"), { reasoning_effort: "high" });
  assert.equal(reasoningCapability("gpt-4.1", "gpt-oss-120b").kind, "never");
  assert.equal(reasoningCapability("grok-4-1-fast-non-reasoning").kind, "never");
  assert.equal(reasoningCapability("grok-4-1-fast-reasoning").kind, "always");
  assert.equal(reasoningCapability("qwen/qwen2.5-coder-32b-instruct").kind, "never");
  assert.equal(reasoningCapability("gpt-5.2").kind, "switch");
  assert.deepEqual(availableReasoning(reasoningCapability("grok-4.3")), ["auto", "low", "medium", "off"]);
  assert.equal(reasoningFields("grok-4.3", "high").reasoning_effort, "medium");
});

test("the actual provider receives its own reasoning parameters on tool and fallback turns", () => {
  const settings = { choice: "high", userText: "привет", endpoint: "https://api.groq.com/openai/v1/chat/completions" } as const;
  const tool = { vvToolTurn: true, tools: [{ type: "function" }] };
  assert.deepEqual(applyChatReasoning(tool, "openai/gpt-oss-120b", "my-alias", settings), {
    tools: tool.tools, reasoning_effort: "high", include_reasoning: true,
  });
  assert.deepEqual(applyChatReasoning({ vvToolTurn: true }, "deepseek-v4-pro", "my-alias", settings), {
    thinking: { type: "disabled" },
  });
  assert.deepEqual(applyChatReasoning(tool, "gpt-4.1", "gpt-oss-120b", settings), { tools: tool.tools });
  assert.deepEqual(applyChatReasoning(tool, "gpt-5.2", "my-alias", { ...settings, choice: "off" }), {
    tools: tool.tools, reasoning_effort: "none",
  });
  assert.deepEqual(applyChatReasoning({}, "qwen/qwen3.8-27b", "", settings), { reasoning_effort: "high" });
  assert.deepEqual(applyChatReasoning({}, "openai/gpt-oss-20b", "", { ...settings, endpoint: "https://example.com" }), {
    reasoning_effort: "high",
  });
});

test("tool turn reasoning is capability-gated, and explicit off remains off", () => {
  const endpoint = "https://api.deepseek.com/v1/chat/completions";
  const tool = { stream: true, tools: [{}], messages: [{ role: "user", content: "Разбери и вычисли результат" }] };
  const settings = { choice: "auto", userText: "Разбери и вычисли результат", endpoint } as const;
  const native = applyChatReasoning(tool, "deepseek-v4-pro", "", settings);
  assert.deepEqual(native.thinking, { type: "enabled" });
  assert.equal(native.reasoning_effort, "high");
  const oldAssistant = applyChatReasoning({ ...tool, messages: [{ role: "assistant", content: "уточните" }, ...tool.messages] }, "deepseek-v4-pro", "", settings);
  assert.deepEqual(oldAssistant.thinking, { type: "disabled" });
  assert.deepEqual(applyChatReasoning(tool, "deepseek-v4-pro", "", { ...settings, choice: "off" }).thinking, { type: "disabled" });
  assert.deepEqual(applyChatReasoning(tool, "deepseek-v4-pro", "", { ...settings, endpoint: "https://example.com" }).thinking, { type: "disabled" });
  assert.equal(applyChatReasoning(tool, "gpt-5.2", "", settings).reasoning_effort, "high");
  assert.equal(applyChatReasoning(tool, "gpt-5.2", "", { ...settings, userText: "привет" }).reasoning_effort, "low");
});

test("documented Qwen tool-thinking requires streaming", () => {
  const settings = { choice: "high", userText: "Разбери и вычисли результат", endpoint: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions" } as const;
  assert.deepEqual(applyChatReasoning({ stream: true, tools: [{}] }, "qwen3.6-plus", "", settings), {
    stream: true, tools: [{}], enable_thinking: true,
  });
  assert.equal(applyChatReasoning({ stream: false, tools: [{}] }, "qwen3.6-plus", "", settings).enable_thinking, false);
  assert.equal(applyChatReasoning({ stream: true, tools: [{}] }, "qwen3.6-plus", "", { ...settings, endpoint: "https://example.com" }).enable_thinking, false);
});

test("reasoning compatibility retry does not re-enable provider-default thinking", () => {
  const request = {
    thinking: { type: "enabled" }, reasoning_effort: "high",
    messages: [{ role: "assistant", reasoning_content: "trace" }],
  };
  assert.equal(softenReasoning(request, "The reasoning_content must be passed back in thinking mode"), true);
  assert.deepEqual(request, { thinking: { type: "disabled" }, messages: [{ role: "assistant" }] });
  const nonStreaming = { enable_thinking: true };
  assert.equal(softenReasoning(nonStreaming, "enable_thinking only supports stream calls"), true);
  assert.deepEqual(nonStreaming, { enable_thinking: false });
  assert.equal(softenReasoning(nonStreaming, "unknown parameter enable_thinking"), true);
  assert.deepEqual(nonStreaming, {});
});
