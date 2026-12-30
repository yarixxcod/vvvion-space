import type { ChatPart } from "./types.ts";

type Turn = { role: string; content: string | ChatPart[] };

const bytes = new TextEncoder();
export function approxTextTokens(text: string) {
  // Three bytes for a token: a Latin letter is a third of a token, a Russian one two thirds, a hieroglyph a whole one.
  // Modern models spend less than that, so the estimate stays on the safe side without doubling every Russian text.
  return Math.ceil(bytes.encode(text).length / 3);
}

/** Families whose every current model reads at least 128 thousand tokens. */
const ROOMY = /deepseek|claude|gemini|grok|gpt-(?:4o|4\.1|[5-9])|(?:^|\/)o[134](?:-|$)|qwen-?[3-9]|glm-?[4-9]|kimi|minimax|mistral-(?:large|medium|small)|llama-?(?:3\.[1-3]|4)/i;

/** An alias or an unknown route gets a smaller window; a provider that still refuses makes the caller shrink it (see rejectsContextLength). */
export function chatContextWindow(model: string, custom: boolean) {
  if (/^(?:gpt-3\.5|gpt-4(?:-\d{4})?$|llama-2)/i.test(model)) return 8_192;
  if (ROOMY.test(model)) return custom ? 65_536 : 128_000;
  return custom ? 32_768 : 65_536;
}

function partCost(part: ChatPart): number {
  // Estimate media separately from encoded upload size, capped at normalization.
  return part.type === "text" ? approxTextTokens(part.text) : 1_600;
}

function clip(text: string, tokens: number): string {
  if (approxTextTokens(text) <= tokens) return text;
  const suffix = "\n[Текст сокращён по лимиту контекста]";
  const codepoints = Array.from(text);
  let lo = 0, hi = codepoints.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (approxTextTokens(codepoints.slice(0, mid).join("") + suffix) <= tokens) lo = mid;
    else hi = mid - 1;
  }
  return lo ? codepoints.slice(0, lo).join("") + suffix : "";
}

/** Mutate only transient provider history. Never truncate the stored chat. */
export function fitChatContext(turns: Turn[], window: number, output: number, tools: unknown[] = []) {
  const toolsCost = tools.length ? approxTextTokens(JSON.stringify(tools)) : 0;
  const systemCost = typeof turns[0]?.content === "string" && turns[0]?.role === "system"
    ? approxTextTokens(turns[0].content) + 12 : 0;
  let remaining = window - systemCost - output - toolsCost - 256;
  let newestUser = turns.length - 1;
  while (newestUser >= 0 && turns[newestUser]?.role !== "user") newestUser--;
  if (newestUser < 0 || remaining < 64) return false;
  const start = turns[0]?.role === "system" ? 1 : 0;
  const kept: Turn[] = [];
  for (let i = newestUser; i >= start; i--) {
    const turn = turns[i];
    const cost = 12 + (typeof turn.content === "string"
      ? approxTextTokens(turn.content) : turn.content.reduce((total, part) => total + partCost(part) + 8, 0));
    if (cost > remaining) {
      if (i !== newestUser) break;
      // Don't silently discard explicit attachments. Keep their order and clip
      // combined text, or reject if even the images won't fit this model.
      if (typeof turn.content === "string") {
        const text = clip(turn.content, remaining - 12);
        if (!text) return false;
        kept.push({ ...turn, content: text });
      } else {
        const images = turn.content.filter(part => part.type === "image_url");
        const left = remaining - 20 - images.reduce((sum, part) => sum + partCost(part) + 8, 0);
        if (left < 0) return false;
        const text = clip(turn.content.flatMap(part => part.type === "text" ? [part.text] : []).join("\n\n"), left);
        const parts: ChatPart[] = text ? [{ type: "text", text }, ...images] : images;
        if (!parts.length) return false;
        kept.push({ ...turn, content: parts });
      }
      break;
    }
    kept.push(turn);
    remaining -= cost;
  }
  // Avoid starting the retained conversation mid-answer.
  while (kept.at(-1)?.role === "assistant") kept.pop();
  turns.splice(start, turns.length - start, ...kept.reverse());
  return true;
}

export type RouteTokenCaps = { context?: number; maxOutput?: number };
type ChatRoute = { url: string; model?: string };
const validContext = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 2_048 && value <= 20_000_000;
const validOutput = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 256 && value <= 1_000_000;

/** Both keys are absolute upstream identifiers, not UI aliases; request data cannot
 * override these deployment-controlled limits. Bad config fails closed to defaults. */
export function verifiedRouteCaps(config: unknown, url: string, upstreamId: string): RouteTokenCaps {
  if (!config || typeof config !== "object" || !Object.hasOwn(config, url)) return {};
  const row = (config as Record<string, unknown>)[url];
  if (!row || typeof row !== "object" || !Object.hasOwn(row, upstreamId)) return {};
  const value = (row as Record<string, unknown>)[upstreamId];
  if (!value || typeof value !== "object") return {};
  const { context, maxOutput } = value as Record<string, unknown>;
  return {
    ...(validContext(context) ? { context } : {}),
    ...(validOutput(maxOutput) ? { maxOutput } : {}),
  };
}

/** Pick an envelope safe for the busiest route and its failovers. External public
 * specs may lower the fallback for an exact ID, but never enlarge it, change a
 * deployment-configured limit or decide runtime tool/reasoning support. */
export function resolveChatTokenBudget(
  model: string, routes: ChatRoute[], custom: boolean, requested: unknown,
  profileOutput: (upstreamId: string) => number,
  verified: (url: string, upstreamId: string) => RouteTokenCaps = () => ({}),
  cachedContext: (upstreamId: string) => number | undefined = () => undefined,
) {
  let contextWindow = Infinity;
  let maxOutput = Infinity;
  for (const route of routes.length ? routes : [{ url: "", model }]) {
    const upstreamId = route.model || model;
    const caps = verified(route.url, upstreamId);
    const cached = validContext(caps.context) ? undefined : cachedContext(upstreamId);
    const fallback = chatContextWindow(upstreamId, custom);
    const window = validContext(caps.context) ? caps.context
      : validContext(cached) ? Math.min(fallback, cached) : fallback;
    contextWindow = Math.min(contextWindow, window);
    maxOutput = Math.min(maxOutput, validOutput(caps.maxOutput) ? caps.maxOutput : profileOutput(upstreamId));
  }
  const wanted = typeof requested === "number" && Number.isFinite(requested) ? Math.max(256, Math.floor(requested)) : 4_096;
  return { contextWindow, outputTokens: Math.min(maxOutput, Math.floor(contextWindow / 4), wanted) };
}

/** A real context rejection is not permission to retry with an uncapped output
 * or different reasoning mode. The configured envelope remains intact. */
export function rejectsContextLength(status: number, raw: string): boolean {
  if (status !== 400 && status !== 422) return false;
  let message = raw.slice(0, 8_000);
  try {
    const parsed = JSON.parse(message) as { error?: { code?: unknown; message?: unknown }; code?: unknown; message?: unknown };
    if (parsed.error?.code === "context_length_exceeded" || parsed.code === "context_length_exceeded") return true;
    if (typeof parsed.error?.message === "string") message = parsed.error.message;
    else if (typeof parsed.message === "string") message = parsed.message;
  } catch { /* Gateway can return plain text. */ }
  return /\bcontext[_ ]length[_ ]exceeded\b|\b(?:maximum|max) context (?:length|window|size)\b|\b(?:context(?: length| window| size)?|token limit)\b.{0,60}\b(?:exceed(?:ed|s)?|too (?:long|large))\b|\b(?:prompt|input(?: tokens?)?)\b.{0,45}\b(?:is too long|exceeds? (?:the |model )?(?:max|context|token))\b/i.test(message);
}
