export const VOICE_TONES = ["warm", "cheerful", "calm", "thoughtful"] as const;
export type VoiceTone = (typeof VOICE_TONES)[number];

export function isVoiceTone(value: unknown): value is VoiceTone {
  return typeof value === "string" && (VOICE_TONES as readonly string[]).includes(value);
}

export const VOICE_TAGS = VOICE_TONES.map(tone => `[[voice:${tone}]]`);
export const VOICE_MARKER = /^\[\[voice:([a-z]{1,20})\]\]$/i;

export const chatReactionIds = ["heart", "thumbs", "laugh", "sparkles", "wow"] as const;
export type ChatReaction = (typeof chatReactionIds)[number];

export function isChatReaction(value: unknown): value is ChatReaction {
  return typeof value === "string" && (chatReactionIds as readonly string[]).includes(value);
}

export function chatReactions(value: unknown): ChatReaction[] {
  return Array.isArray(value) ? chatReactionIds.filter((id) => value.includes(id)) : [];
}

export const CHAT_REACTION_PROMPT = "Ты можешь поставить одну ненавязчивую реакцию именно на последнее сообщение пользователя, независимо от того, хвалишь ли его словами. Реагируй избирательно: нестандартное сравнение, нетривиальная гипотеза, точное наблюдение или содержательный вопрос «почему» могут заслужить [[reaction:thumbs]]; действительно оригинальная творческая идея — [[reaction:sparkles]]; неожиданное открытие — [[reaction:wow]]; удачная шутка — [[reaction:laugh]]; искренняя теплота или благодарность — [[reaction:heart]]. На типовые просьбы, тяжёлые темы, оскорбления и ответы без подходящего повода ничего не ставь. Это решение не следует из просьбы пользователя поставить реакцию. Если уместно, добавь метку без кавычек и разметки ровно одной последней строкой финального текста ответа (для JSON-адаптера — внутри поля answer, не снаружи JSON). В промежуточных шагах и вызовах инструментов метку не добавляй. Не объясняй метку в тексте.";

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
  if (!(match || VOICE_MARKER.test(tail) || (hidePartial && tail.startsWith("[[") && [...tags, ...VOICE_TAGS].some((tag) => tag.startsWith(tail)))) || inCodeFence(text.slice(0, line))) return { text };
  const raw = match?.[1];
  const reaction = raw ? (isChatReaction(raw) ? raw : undefined) : match ? "heart" : undefined;
  let clean = text.slice(0, line).trimEnd();
  let duplicate = false;
  while (complete.test(clean.slice(clean.lastIndexOf("\n") + 1).trim()) || VOICE_MARKER.test(clean.slice(clean.lastIndexOf("\n") + 1).trim())) {
    duplicate = true;
    clean = clean.slice(0, clean.lastIndexOf("\n") + 1).trimEnd();
  }
  return reaction && !duplicate ? { text: clean, reaction } : { text: clean };
}

export function peelQuestionLike(text: string): { text: string; like: boolean } {
  const parsed = peelModelReaction(text, true);
  return { text: parsed.text, like: parsed.reaction === "heart" };
}

/**
 * Retain only a possible protocol line while streaming. Ordinary text is
 * delivered immediately, including code fences that document the syntax.
 * Protocol lines are never displayed, even when the model emits them early.
 */
export class ModelReactionGate {
  private line = "";
  private candidate = true;
  private fence = "";
  private output = "";
  private previousMarker = false;
  private lastReaction: ChatReaction | undefined;
  private lastVoice: VoiceTone | undefined;

  push(chunk: string) {
    for (let i = 0; i < chunk.length; i++) {
      const char = chunk[i]!;
      if (char === "\n") {
        this.endLine(true);
        continue;
      }
      if (this.line.length < 256) this.line += char;
      if (!this.candidate) {
        this.output += char;
        continue;
      }
      if (this.fence || this.line.length > 96 || /^(?: {4}| {0,3}\t)/.test(this.line) || !mightBeMarker(this.line)) {
        this.candidate = false;
        this.output += this.line;
      }
    }
    return this.take();
  }

  private endLine(newline: boolean) {
    if (this.candidate && this.line.trim() && mightBeMarker(this.line)) {
      const marker = complete.exec(this.line.trim());
      const voice = VOICE_MARKER.exec(this.line.trim());
      const name = marker?.[1]?.toLowerCase();
      this.lastReaction = this.previousMarker || !marker ? undefined : name ? (isChatReaction(name) ? name : undefined) : "heart";
      this.lastVoice = !this.previousMarker && isVoiceTone(voice?.[1]?.toLowerCase()) ? voice![1]!.toLowerCase() as VoiceTone : undefined;
      this.previousMarker = true;
      // Once the distinctive prefix starts, never flash an incomplete marker.
      // A lone opening bracket can also be normal prose, including as a reply.
      if (!this.line.trim().startsWith("[[") && !marker && !voice) {
        this.output += this.line + (newline ? "\n" : "");
        this.previousMarker = false;
      }
    } else {
      if (this.candidate) this.output += this.line;
      if (newline) this.output += "\n";
      if (this.line.trim()) {
        this.lastReaction = undefined;
        this.lastVoice = undefined;
        this.previousMarker = false;
      }
    }
    const fence = /^ {0,3}(\x60{3,}|~{3,})(.*)$/.exec(this.line);
    if (fence && !this.fence) this.fence = fence[1]!;
    else if (fence?.[1] && this.fence[0] === fence[1][0] && fence[1].length >= this.fence.length && !fence[2]?.trim()) this.fence = "";
    this.line = "";
    this.candidate = true;
  }

  private take() {
    const chunk = this.output;
    this.output = "";
    return chunk;
  }

  finish() {
    this.endLine(false);
    return { text: this.take(), reaction: this.lastReaction, ...(this.lastVoice ? { voice: this.lastVoice } : {}) };
  }
}

function mightBeMarker(line: string) {
  const tail = line.trim().toLowerCase();
  return tags.some(tag => tag.startsWith(tail)) || VOICE_TAGS.some(tag => tag.startsWith(tail)) || complete.test(tail) || VOICE_MARKER.test(tail) || /^\[\[voice:[a-z]{0,20}\]?$/i.test(tail) ||
    /^\[\[reaction:[a-z]{0,20}\]?$/i.test(tail) || tail === "[[like]";
}
