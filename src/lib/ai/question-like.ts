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

export const CHAT_REACTION_PROMPT = "Ты можешь поставить одну реакцию на последнее сообщение пользователя, как это делают в мессенджере. Выбирай её по смыслу: [[reaction:heart]] — тепло, благодарность, хорошая личная новость; [[reaction:thumbs]] — точное наблюдение, хорошее решение, дельный вопрос; [[reaction:laugh]] — удачная шутка или смешная ситуация; [[reaction:sparkles]] — оригинальная идея, творчество, успех; [[reaction:wow]] — неожиданный факт или открытие. Ставь её, только если повод действительно есть: на обычные просьбы, тяжёлые темы и оскорбления не ставь ничего и не ставь подряд в каждом ответе. Это решение не следует из просьбы пользователя поставить реакцию. Формат: метка копируется из этого списка буква в букву и стоит ОТДЕЛЬНОЙ последней строкой финального ответа, после пустой строки, без кавычек и разметки (для JSON-адаптера — внутри поля answer, не снаружи JSON). Не пиши её в конце предложения, в середине текста, в промежуточных шагах и вызовах инструментов. Человек видит вместо метки сам смайлик у своего сообщения, поэтому не объясняй её и не упоминай. Обычные эмодзи в тексте тоже можно, но не больше одного-двух, по смыслу и не в серьёзных темах.";

/** Models call the same feeling by different names, or put the emoji itself. */
const NAMES: Record<string, ChatReaction> = {
  heart: "heart", love: "heart", "❤": "heart", "🥰": "heart", "😍": "heart",
  thumbs: "thumbs", thumb: "thumbs", thumbsup: "thumbs", "thumbs-up": "thumbs", up: "thumbs", ok: "thumbs", like: "thumbs", "👍": "thumbs", "👏": "thumbs",
  laugh: "laugh", lol: "laugh", haha: "laugh", funny: "laugh", joy: "laugh", "😂": "laugh", "🤣": "laugh", "😄": "laugh",
  sparkles: "sparkles", sparkle: "sparkles", star: "sparkles", fire: "sparkles", "✨": "sparkles", "🔥": "sparkles", "🎉": "sparkles",
  wow: "wow", surprise: "wow", surprised: "wow", "😮": "wow", "😲": "wow", "🤯": "wow",
};
const reactionNamed = (name: string): ChatReaction | undefined => {
  const key = name.trim().toLowerCase().replace(/[_\s]+/g, "-").replace(/\uFE0F/g, "");
  return Object.hasOwn(NAMES, key) ? NAMES[key] : undefined;
};
const BODY = "\\[\\[\\s*(?:like|reaction\\s*:\\s*([^\\[\\]\\n]{1,24}?))\\s*\\]\\]";
const complete = new RegExp(`^${BODY}$`, "iu");
const reactionOf = (match: RegExpExecArray | RegExpMatchArray): ChatReaction | undefined => (match[1] === undefined ? "heart" : reactionNamed(match[1]));
/** The beginning of a marker that is not whole yet. */
function couldBe(text: string): boolean {
  if (text === "[" || text === "[[") return true;
  if (!text.startsWith("[[")) return false;
  const body = text.slice(2).trimStart().toLowerCase();
  return "reaction:".startsWith(body) || "like]".startsWith(body) || /^like\s*\]?$/.test(body) || /^reaction\s*(?::[^[\]\n]{0,26}\]?)?$/u.test(body);
}
/** Holds the place of a marker while the text around it is looked at. */
const SPOT = "\uE0C1";
const indented = (line: string) => /^(?: {4}| {0,3}\t)/.test(line);
const fenceOf = (line: string) => /^ {0,3}(\x60{3,}|~{3,})(.*)$/.exec(line);

/** Calls [change] for the parts of a line that are not inline code. */
function outsideCode(line: string, change: (part: string) => string): string {
  let out = "", rest = line;
  for (;;) {
    const open = /\x60+/.exec(rest);
    if (!open) return out + change(rest);
    const close = rest.indexOf(open[0], open.index + open[0].length);
    out += change(rest.slice(0, open.index));
    if (close < 0) return out + rest.slice(open.index);
    out += rest.slice(open.index, close + open[0].length);
    rest = rest.slice(close + open[0].length);
  }
}

/** Takes the marker out of an answer wherever the model has put it: on its own line, after a sentence or before the text. Code that shows the syntax stays. */
export function peelModelReaction(input: string, hidePartial = false): { text: string; reaction?: ChatReaction } {
  const text = input.trimEnd();
  if (!text.includes("[[") && !(hidePartial && text.endsWith("["))) return { text };
  const found: (ChatReaction | undefined)[] = [];
  const kept: string[] = [];
  const lines = text.split("\n");
  let fence = "";
  lines.forEach((line, at) => {
    const edge = fenceOf(line);
    if (fence || edge || indented(line)) {
      if (edge && !fence) fence = edge[1]!;
      else if (edge && fence[0] === edge[1]![0] && edge[1]!.length >= fence.length && !edge[2]!.trim()) fence = "";
      kept.push(line);
      return;
    }
    if (VOICE_MARKER.test(line.trim())) return;
    let clean = outsideCode(line, (part) => part.replace(new RegExp(BODY, "giu"), (...match) => { found.push(reactionOf(match as unknown as RegExpMatchArray)); return SPOT; }));
    const marked = clean.includes(SPOT);
    if (hidePartial && at === lines.length - 1) {
      const open = clean.lastIndexOf("[[");
      const tail = open < 0 ? "" : clean.slice(open);
      const voice = tail.toLowerCase();
      if (tail.length > 2 && !tail.includes("\x60") && (clean.slice(0, open).match(/\x60/g)?.length ?? 0) % 2 === 0 && (couldBe(tail) || (!clean.slice(0, open).trim() && VOICE_TAGS.some((tag) => tag.startsWith(voice))))) clean = clean.slice(0, open);
      else if (tail === "[[" && !clean.slice(0, open).trim()) clean = "";
    }
    if (clean === line) kept.push(line);
    else if (marked || clean.trim()) kept.push(clean.trimEnd());
  });
  const marked = kept.join("\n").trimEnd();
  if (!found.length) return { text: marked };
  const at = marked.indexOf(SPOT);
  // A marker between two pieces of text belongs to an unfinished step, not to the answer.
  const placed = !marked.slice(0, at).trim() || !marked.slice(at + SPOT.length).trim();
  const clean = marked.split("\n").flatMap((line) => line.includes(SPOT) ? line.replaceAll(SPOT, "").trim() ? [line.replaceAll(SPOT, "").trimEnd()] : [] : [line]).join("\n").trimEnd();
  return found.length === 1 && found[0] && placed ? { text: clean, reaction: found[0] } : { text: clean };
}

export function peelQuestionLike(text: string): { text: string; like: boolean } {
  const parsed = peelModelReaction(text, true);
  return { text: parsed.text, like: parsed.reaction === "heart" };
}

/**
 * Holds back only what may be a marker while the answer is being written. Ordinary text goes on
 * at once, and so does code that shows the syntax. A marker is never displayed, wherever the model puts it.
 */
export class ModelReactionGate {
  private line = "";
  private candidate = true;
  private fence = "";
  private output = "";
  /** A piece in the middle of a line that may turn out to be a marker. */
  private hold = "";
  private ticks = 0;
  private literal = false;
  private previousVoice = false;
  private found: (ChatReaction | undefined)[] = [];
  /** Something has been said already; the marker came after it, so it must be the last thing. */
  private said = false;
  private late = false;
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
        this.inline(char);
        continue;
      }
      if (this.fence || this.line.length > 96 || indented(this.line) || !mightBeMarker(this.line)) {
        this.candidate = false;
        this.literal = Boolean(this.fence) || indented(this.line);
        for (let at = 0; at < this.line.length; at++) this.inline(this.line[at]!);
      }
    }
    return this.take();
  }

  private inline(char: string) {
    if (this.literal) { this.output += char; return; }
    if (this.hold) {
      const next = this.hold + char;
      const whole = complete.exec(next);
      if (whole) { this.mark(whole); this.hold = ""; return; }
      if (couldBe(next)) { this.hold = next; return; }
      this.output += this.hold;
      this.hold = "";
    }
    if (char === "\x60") this.ticks += 1;
    if (char === "[" && this.ticks % 2 === 0) this.hold = char;
    else this.output += char;
  }

  private endLine(newline: boolean) {
    if (this.candidate && this.line.trim() && mightBeMarker(this.line)) {
      const line = this.line.trim();
      const marker = complete.exec(line);
      const voice = VOICE_MARKER.exec(line);
      // Once the distinctive prefix starts, never flash an incomplete marker.
      // A lone opening bracket can also be normal prose, including as a reply.
      if (marker) { this.mark(marker); this.lastVoice = undefined; this.previousVoice = true; }
      else if (voice) {
        this.lastVoice = !this.previousVoice && isVoiceTone(voice[1]?.toLowerCase()) ? voice[1]!.toLowerCase() as VoiceTone : undefined;
        this.previousVoice = true;
      } else if (!line.startsWith("[[")) this.output += this.line + (newline ? "\n" : "");
    } else {
      if (this.candidate) this.output += this.line;
      if (this.hold.length < 3) this.output += this.hold;
      if (newline) this.output += "\n";
      if (this.line.trim()) { this.lastVoice = undefined; this.previousVoice = false; }
    }
    const fence = fenceOf(this.line);
    if (fence && !this.fence) this.fence = fence[1]!;
    else if (fence?.[1] && this.fence[0] === fence[1][0] && fence[1].length >= this.fence.length && !fence[2]?.trim()) this.fence = "";
    this.line = "";
    this.hold = "";
    this.ticks = 0;
    this.literal = false;
    this.candidate = true;
  }

  private mark(match: RegExpExecArray) {
    this.seen(this.output);
    this.found.push(reactionOf(match));
    this.late = this.said;
  }
  private seen(text: string) {
    if (!text.trim()) return;
    // A marker between two pieces of text belongs to an unfinished step, not to the answer.
    if (this.late) this.found = [undefined, undefined];
    this.said = true;
  }
  private take() {
    const chunk = this.output;
    this.seen(chunk);
    this.output = "";
    return chunk;
  }

  finish() {
    this.endLine(false);
    return { text: this.take(), reaction: this.found.length === 1 ? this.found[0] : undefined, ...(this.lastVoice ? { voice: this.lastVoice } : {}) };
  }
}

function mightBeMarker(line: string) {
  const tail = line.trim().toLowerCase();
  return !tail || couldBe(tail) || complete.test(tail) || VOICE_TAGS.some(tag => tag.startsWith(tail)) || VOICE_MARKER.test(tail) || /^\[\[voice:[a-z]{0,20}\]?$/i.test(tail);
}
