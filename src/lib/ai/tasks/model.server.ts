import { fitAgentRequest, type AgentWire } from "@/lib/ai/agent-context";
import { approxTextTokens, resolveChatTokenBudget } from "@/lib/ai/chat-context";
import { modelProfile } from "@/lib/ai/model-profile";
import { createProviderRouter } from "@/lib/ai/provider-router";
import { parseProviderUsage } from "@/lib/ai/provider-usage";
import { builtinTargets, callChat, splitAnswer, toolCallsOf } from "@/lib/ai/proxy.server";
import { applyChatReasoning } from "@/lib/ai/reasoning";
import { replyHitLimit } from "@/lib/ai/reply-limit";
import { pruneWire, type TaskCall } from "./core.ts";
import type { TaskDeps, ToolSchema } from "./loop.ts";

/** One round of a model with tools, outside a web request: long jobs and the Telegram bot. */
export function createTaskModel(model: string, targets: Exclude<ReturnType<typeof builtinTargets>, Response>, signal: AbortSignal, allSchemas: () => ToolSchema[], taskIndex: (messages: AgentWire[]) => number = () => 1): TaskDeps["model"] {
  const { contextWindow, outputTokens } = resolveChatTokenBudget(model, targets, false, undefined, (id) => modelProfile(id, "builtin").maxOutputTokens);
  return async (messages, tools, plain, maxTokens) => {
    const router = createProviderRouter(targets, (url, headers, body, wait, secret) =>
      callChat(url, headers, applyChatReasoning(body, typeof body.model === "string" ? body.model : "", model, { choice: tools ? "auto" : "off", userText: "", endpoint: url }), wait, secret),
    signal, 90_000, plain ? { nativeTools: false } : {});
    // A history with tool calls needs its tool list even when no call is allowed.
    const talked = messages.some((item) => item.role === "tool" || item.tool_calls);
    const schemas = tools ?? (talked ? allSchemas() : undefined);
    let wire = messages;
    let fit = fitAgentRequest(wire, schemas, contextWindow, Infinity, Math.min(maxTokens, outputTokens), taskIndex(wire));
    if (fit.output < 1_200 && messages.length > 6) {
      wire = pruneWire(messages, 2, 300);
      fit = fitAgentRequest(wire, schemas, contextWindow, Infinity, Math.min(maxTokens, outputTokens), taskIndex(wire));
    }
    if (fit.output < 256) return { ok: false, error: "context", fatal: true };
    try {
      const attempt = await router.send({ model, stream: false, messages: fit.messages, max_tokens: fit.output, vvToolTurn: true,
        ...(schemas ? { tools: schemas, tool_choice: tools ? "auto" : "none" } : {}) });
      if (attempt.blocked) return { ok: false, error: "denied", fatal: true };
      if (attempt.failed) { await attempt.response.body?.cancel().catch(() => undefined); return { ok: false, error: "provider" }; }
      const body = (await attempt.response.json()) as Record<string, unknown>;
      const parts = splitAnswer(body);
      const usage = parseProviderUsage(body.usage);
      const message = (Array.isArray(body.choices) ? body.choices[0] : null) as { message?: { reasoning_content?: unknown } } | null;
      const reasoning = typeof message?.message?.reasoning_content === "string" ? message.message.reasoning_content : undefined;
      return {
        ok: true, text: parts.text, reasoning, calls: toolCallsOf(body) as TaskCall[], cut: replyHitLimit(body), plain: attempt.plainTools === true || plain,
        tokens: usage?.total_tokens ?? fit.estimatedInput + approxTextTokens(parts.text + parts.reason),
      };
    } catch (error) {
      signal.throwIfAborted();
      console.warn("[agent-task] model", error instanceof Error ? error.name : "error");
      return { ok: false, error: "provider" };
    }
  };
}
