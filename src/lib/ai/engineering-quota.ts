import { approxTextTokens } from "./chat-context.ts";
import type { Usage } from "./types.ts";

type Span = { text: string; engineeringStart: number; engineeringEnd: number };
type Wire = { role?: unknown; content?: unknown; [key: string]: unknown };
const row = (v: unknown): Wire => v && typeof v === "object" ? v as Wire : {};
// The ranges deliberately split ASCII from everything else for token estimates.
// eslint-disable-next-line no-control-regex
const cost = (text: string): number => (text.match(/[\u0000-\u007f]+|[^\u0000-\u007f]+/gu) ?? [])
  .reduce((sum, part) => sum + approxTextTokens(part), 0);
function contentCost(content: unknown): number {
  if (typeof content === "string") return cost(content);
  if (Array.isArray(content)) return content.reduce((sum, part: unknown) => {
    const item = row(part);
    if (item.type === "text") return sum + 8 + (typeof item.text === "string" ? cost(item.text) : 0);
    if (item.type === "image_url") return sum + 1600;
    return sum + 8 + cost(JSON.stringify(item));
  }, 0);
  return 0;
}

/** Estimate only the rendered server-owned engineering section's share of
 * reported input. Never subtract output or guess input from total alone. */
export function engineeringQuotaDiscount(usage: Usage | undefined, payload: Record<string, unknown>, span: Span | undefined): number {
  const total = usage?.total_tokens;
  if (!usage || !span || !total || span.engineeringStart >= span.engineeringEnd || !Array.isArray(payload.messages)) return 0;
  const messages = (payload.messages as unknown[]).map(row);
  const system = messages.find(m => m.role === "system")?.content;
  if (typeof system !== "string") return 0;
  const prefix = span.text.slice(0, span.engineeringStart);
  const start = system.indexOf(prefix);
  if (start < 0) return 0;
  // Some closeouts retain only a prefix of the system prompt.
  let end = span.engineeringStart;
  while (end < span.engineeringEnd && system[start + end] === span.text[end]) end++;
  const estimate = cost(span.text.slice(span.engineeringStart, end));
  if (!estimate) return 0;
  const output = usage.completion_tokens;
  const input = Math.max(0, Math.min(total - (output ?? 0), usage.prompt_tokens ?? (output == null ? 0 : total - output)));
  if (!input) return 0;
  const allInput = messages.reduce((sum, m) => {
    const { role: _role, content, ...extra } = m;
    return sum + 12 + contentCost(content) + (Object.keys(extra).length ? cost(JSON.stringify(extra)) : 0);
  }, 0) + (payload.tools ? cost(JSON.stringify(payload.tools)) : 0);
  return Math.max(0, Math.min(estimate, Math.floor(input * estimate / Math.max(allInput, estimate))));
}
