export const chatReactionIds = ["heart", "thumbs", "laugh", "sparkles", "wow"] as const;
export type ChatReaction = (typeof chatReactionIds)[number];

export function isChatReaction(value: unknown): value is ChatReaction {
  return typeof value === "string" && (chatReactionIds as readonly string[]).includes(value);
}

export function chatReactions(value: unknown): ChatReaction[] {
  return Array.isArray(value) ? chatReactionIds.filter((id) => value.includes(id)) : [];
}

export const CHAT_REACTION_PROMPT = "Реакция к последнему сообщению пользователя необязательна. При уместном поводе после обычного ответа добавь ровно одну отдельную последнюю строку [[reaction:heart]] (теплота или благодарность), [[reaction:thumbs]] (удачная мысль или успех), [[reaction:laugh]] (действительно шутка), [[reaction:sparkles]] (творческая идея), [[reaction:wow]] (искреннее удивление). Не ставь реакцию на обычные просьбы, оскорбления, тяжёлые темы или каждое сообщение подряд. Только одна метка, без кавычек и блока кода; не объясняй её в тексте.";

const tags = ["[[like]]", ...chatReactionIds.map((id) => "[[reaction:" + id + "]]")];
const complete = /^(?:\[\[like\]\]|\[\[reaction:([a-z]{1,20})\]\])$/i;

function inCodeFence(text: string): boolean {
  let open: string | undefined;
  for (const line of text.split("\n")) {
    const fence = /^ {0,3}(\x60{3,}|~{3,})(.*)$/.exec(line);
    if (!fence) continue;
    if (!open) open = fence[1];
    else if (open[0] === fence[1][0] && fence[1].length >= open.length && !fence[2].trim()) open = undefined;
  }
  return Boolean(open);
}

export function peelModelReaction(input: string, hidePartial = false): { text: string; reaction?: ChatReaction } {
  const text = input.trimEnd();
  const line = text.lastIndexOf("\n") + 1;
  const lastLine = text.slice(line);
  if (/^(?: {4}| {0,3}\t)/.test(lastLine)) return { text };
  const tail = lastLine.trim().toLowerCase();
  // Older assistants appended this marker to the sentence instead of a separate line.
  const inlineLegacy = /[ \t]+\[\[like\]\]$/i.exec(lastLine);
  if (inlineLegacy && lastLine.slice(0, inlineLegacy.index).trim() && !inCodeFence(text.slice(0, line))) {
    const prefix = lastLine.slice(0, inlineLegacy.index);
    const backtickRuns = prefix.match(/\x60+/g);
    if (!backtickRuns || backtickRuns.length % 2 === 0) {
      return { text: (text.slice(0, line) + prefix).trimEnd(), reaction: "heart" };
    }
  }
  const match = complete.exec(tail);
  if (!(match || (hidePartial && tail.startsWith("[[") && tags.some((tag) => tag.startsWith(tail)))) || inCodeFence(text.slice(0, line))) return { text };
  const raw = match?.[1];
  const reaction = raw ? (isChatReaction(raw) ? raw : undefined) : match ? "heart" : undefined;
  let clean = text.slice(0, line).trimEnd();
  let duplicate = false;
  while (complete.test(clean.slice(clean.lastIndexOf("\n") + 1).trim())) {
    duplicate = true;
    clean = clean.slice(0, clean.lastIndexOf("\n") + 1).trimEnd();
  }
  return reaction && !duplicate ? { text: clean, reaction } : { text: clean };
}

export function peelQuestionLike(text: string): { text: string; like: boolean } {
  const parsed = peelModelReaction(text, true);
  return { text: parsed.text, like: parsed.reaction === "heart" };
}
