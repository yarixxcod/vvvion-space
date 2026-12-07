/** Shared scanner for transcript, plain copy and Markdown export. No HTML is parsed here. */
export type ChatCardPart =
  | { kind: "markdown"; text: string }
  | { kind: "card"; html: string; closed: boolean; overflow: boolean };

export const MAX_CHAT_CARDS = 4;
const FENCE = /^ {0,3}(`{3,}|~{3,})([^\r\n]*)$/;
const CARD_LABEL = "vvvion-card";

export function splitChatCards(text: string): ChatCardPart[] {
  if (!text.toLowerCase().includes(CARD_LABEL)) return [{ kind: "markdown", text }];
  const parts: ChatCardPart[] = [];
  let from = 0, cardCount = 0;
  let fence: { char: string; length: number; card: boolean; start: number; body: number } | null = null;
  for (const line of text.matchAll(/[^\r\n]*(?:\r\n|\n|\r|$)/g)) {
    if (!line[0]) continue;
    const at = line.index ?? 0;
    const end = at + line[0].length;
    const value = line[0].replace(/[\r\n]+$/, "");
    const marker = FENCE.exec(value);
    if (!marker) continue;
    const run = marker[1]!;
    const info = marker[2]!.trim();
    if (fence) {
      if (info || run[0] !== fence.char || run.length < fence.length) continue;
      if (fence.card) {
        if (fence.start > from) parts.push({ kind: "markdown", text: text.slice(from, fence.start) });
        parts.push({ kind: "card", html: text.slice(fence.body, at), closed: true, overflow: ++cardCount > MAX_CHAT_CARDS });
        from = end;
      }
      fence = null;
    } else if (run[0] !== "`" || !info.includes("`")) {
      fence = { char: run[0]!, length: run.length, card: info.toLowerCase() === CARD_LABEL, start: at, body: end };
    }
  }
  if (fence?.card) {
    if (fence.start > from) parts.push({ kind: "markdown", text: text.slice(from, fence.start) });
    parts.push({ kind: "card", html: text.slice(fence.body), closed: false, overflow: ++cardCount > MAX_CHAT_CARDS });
  } else if (from < text.length) parts.push({ kind: "markdown", text: text.slice(from) });
  return parts;
}

export function stripChatCards(text: string): string {
  return splitChatCards(text).map(part => part.kind === "markdown" ? part.text : "").join("");
}
