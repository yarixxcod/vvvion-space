import type { ChatPart } from "./types.ts";

type Turn = { role: string; content: string | ChatPart[] };

const bytes = new TextEncoder();
export function approxTextTokens(text: string) {
  const size = bytes.encode(text).length;
  const commonAscii = size === text.length;
  return commonAscii ? Math.ceil(size / 3) : Math.ceil(size / 2);
}

export function chatContextWindow(model: string, custom: boolean) {
  if (/^(?:gpt-3\.5|gpt-4(?:-\d{4})?$|llama-2)/i.test(model)) return 8_192;
  return custom ? 16_384 : 32_768; // Deliberately conservative for aliases and mixed provider routes.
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
