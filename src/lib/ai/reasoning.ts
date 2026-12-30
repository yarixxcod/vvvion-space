const OPEN_TAGS = ["<think>", "<thinking>"];
const CLOSE_TAGS = ["</think>", "</thinking>"];

function clip(value: unknown): string {
  return typeof value === "string" ? value.slice(0, 8_000) : "";
}

function firstText(...values: unknown[]): string {
  for (const value of values) {
    const text = clip(value);
    if (text) return text;
  }
  return "";
}

function partType(part: Record<string, unknown>): string {
  return typeof part.type === "string" ? part.type : "";
}

function isReasonType(type: string): boolean {
  return type === "reasoning" || type === "thinking" || type === "reasoning_text" || type === "reasoning_summary";
}

function visibleContent(value: unknown): string {
  if (typeof value === "string") return value;
  if (!Array.isArray(value)) return "";
  return value
    .map((part) => {
      if (typeof part === "string") return part;
      if (!part || typeof part !== "object") return "";
      const record = part as Record<string, unknown>;
      if (isReasonType(partType(record))) return "";
      if (typeof record.text === "string") return record.text;
      if (typeof record.content === "string") return record.content;
      return "";
    })
    .join("");
}

function detailsText(value: unknown): string {
  if (typeof value === "string") return clip(value);
  if (!value || typeof value !== "object") return "";
  if (Array.isArray(value)) return value.map((part) => detailsText(part)).join("");
  const record = value as Record<string, unknown>;
  return firstText(record.text, record.content, record.summary, record.reasoning);
}

function reasonParts(value: unknown): string {
  if (!Array.isArray(value)) return "";
  return value
    .map((part) => {
      if (!part || typeof part !== "object") return "";
      const record = part as Record<string, unknown>;
      if (!isReasonType(partType(record))) return "";
      if (typeof record.text === "string") return record.text;
      if (typeof record.reasoning === "string") return record.reasoning;
      if (typeof record.content === "string") return record.content;
      return "";
    })
    .join("");
}

/** Split a provider payload into the visible answer and the reasoning trace. */
export function extractPieces(payload: Record<string, unknown>): { text: string; reason: string } {
  const type = typeof payload.type === "string" ? payload.type : "";
  if (
    type === "response.reasoning_summary_text.delta" ||
    type === "response.reasoning_text.delta" ||
    type === "response.reasoning.delta"
  ) {
    return { text: "", reason: clip(payload.delta) };
  }
  if (type === "response.output_text.delta") {
    return { text: clip(payload.delta), reason: "" };
  }

  const choices = payload.choices;
  if (Array.isArray(choices) && choices[0] && typeof choices[0] === "object") {
    const choice = choices[0] as Record<string, unknown>;
    const box =
      choice.delta && typeof choice.delta === "object"
        ? (choice.delta as Record<string, unknown>)
        : choice.message && typeof choice.message === "object"
          ? (choice.message as Record<string, unknown>)
          : null;
    if (box) {
      return {
        text: visibleContent(box.content),
        reason: firstText(box.reasoning_content, box.reasoning, box.thinking, detailsText(box.reasoning_details)) || reasonParts(box.content),
      };
    }
    if (typeof choice.text === "string") return { text: choice.text, reason: "" };
  }
  if (typeof payload.output_text === "string") return { text: payload.output_text, reason: "" };
  return { text: "", reason: "" };
}

function findTag(buffer: string, tags: string[]): { index: number; length: number } | null {
  const lower = buffer.toLowerCase();
  let best: { index: number; length: number } | null = null;
  for (const tag of tags) {
    const index = lower.indexOf(tag);
    if (index >= 0 && (!best || index < best.index)) best = { index, length: tag.length };
  }
  return best;
}

function partialTail(buffer: string, tags: string[]): number {
  const lower = buffer.toLowerCase();
  let keep = 0;
  for (const tag of tags) {
    const max = Math.min(buffer.length, tag.length - 1);
    for (let size = max; size > 0; size -= 1) {
      if (lower.endsWith(tag.slice(0, size))) {
        keep = Math.max(keep, size);
        break;
      }
    }
  }
  return keep;
}

/**
 * Pulls `<think>` / `<thinking>` blocks out of a content stream.
 * Tags may arrive split across chunks.
 */
export class ThinkGate {
  private open = false;
  private hold = "";

  push(chunk: string): { answer: string; reason: string } {
    if (!chunk) return { answer: "", reason: "" };
    this.hold += chunk;
    let answer = "";
    let reason = "";
    while (this.hold) {
      if (this.open) {
        const end = findTag(this.hold, CLOSE_TAGS);
        if (!end) {
          const keep = partialTail(this.hold, CLOSE_TAGS);
          reason += this.hold.slice(0, this.hold.length - keep);
          this.hold = this.hold.slice(this.hold.length - keep);
          break;
        }
        reason += this.hold.slice(0, end.index);
        this.hold = this.hold.slice(end.index + end.length);
        this.open = false;
        continue;
      }
      const start = findTag(this.hold, OPEN_TAGS);
      if (!start) {
        const keep = partialTail(this.hold, OPEN_TAGS);
        answer += this.hold.slice(0, this.hold.length - keep);
        this.hold = this.hold.slice(this.hold.length - keep);
        break;
      }
      answer += this.hold.slice(0, start.index);
      this.hold = this.hold.slice(start.index + start.length);
      this.open = true;
    }
    return { answer, reason };
  }

  flush(): { answer: string; reason: string } {
    const rest = this.hold;
    this.hold = "";
    if (!rest) return { answer: "", reason: "" };
    if (this.open) {
      this.open = false;
      return { answer: "", reason: rest };
    }
    return { answer: rest, reason: "" };
  }
}

export type ThinkKind = "switch" | "always" | "never";
export type ReasoningLevel = "low" | "medium" | "high" | "xhigh" | "max";
export type ReasoningChoice = "off" | "auto" | ReasoningLevel;
export type ReasoningCapability = { kind: ThinkKind; levels: ReasoningLevel[] };

type ReasoningProfile = ReasoningCapability & { wire: "effort" | "deepseek" | "qwen" | "none" };
const STANDARD: ReasoningLevel[] = ["low", "medium", "high"];
const NONE: ReasoningProfile = { kind: "never", levels: [], wire: "none" };
const effort = (kind: "switch" | "always", levels = STANDARD): ReasoningProfile => ({ kind, levels, wire: "effort" });

function profile(name: string): ReasoningProfile | undefined {
  const id = name.trim().toLowerCase().split("/").pop()!.replace(/:[a-z0-9_-]+$/, "").replace(/[ _]+/g, "-");
  if (/^(?:gpt-(?:3(?:\b|\.)|4(?:\b|o))|grok-3(?:\b|$))|(?:^|-)non-?(?:reasoning|thinking)(?:-|$)|(?:^|-)instruct(?:-|$)/.test(id)) return NONE;
  if (/^gpt-oss(?:-|$)/.test(id)) return effort("always");
  if (/^deepseek-(?:v?[34]|chat|reasoner|flash|r1)/.test(id)) {
    return { kind: "switch", wire: "deepseek", levels: /^deepseek-(?:v4|flash)/.test(id) ? ["low", "high", "max"] : ["low", "high"] };
  }
  if (/^qwen(?:2|1)(?:[.-]|$)/.test(id)) return NONE;
  if (/^(?:qwq(?:-|$)|qwen.*(?:^|-)thinking(?:-|$))/.test(id)) return { kind: "always", levels: [], wire: "qwen" };
  if (/^qwen(?:[34][0-9.]*|-(?:plus|turbo|max))(?:-|$)/.test(id)) return { kind: "switch", levels: [], wire: "qwen" };
  if (/^grok-4[.-]3(?:-|$)/.test(id)) return effort("switch", ["low", "medium"]);
  if (/^grok-4[.-][67](?:-|$)/.test(id)) return effort("always", [...STANDARD, "xhigh"]);
  if (/^grok-4(?:\b|$)/.test(id)) return effort("always");
  if (/^gpt-[56](?:\.\d+)?-pro(?:-|$)|^o[13]-pro(?:-|$)/.test(id)) return effort("always", ["high"]);
  if (/^gpt-5(?:\.\d+)?-chat(?:-|$)/.test(id)) return NONE;
  if (/^gpt-5[.-]3-codex(?:-|$)|^gpt-5[.-]2-codex(?:-|$)/.test(id)) return effort("always", [...STANDARD, "xhigh"]);
  if (/^gpt-5[.-][245](?:-|$)/.test(id)) return effort("switch", [...STANDARD, "xhigh"]);
  if (/^gpt-5[.-]1(?:-|$)/.test(id)) return effort("switch");
  if (/^gpt-5(?:-|$)|^o[134](?:-|$)|^gpt-6(?:[.-]|$)/.test(id)) return effort("always");
  return undefined;
}

function providerHost(endpoint: string): string {
  if (!URL.canParse(endpoint)) return "";
  const url = new URL(endpoint);
  return url.protocol === "https:" ? url.hostname : "";
}

function groqEndpoint(endpoint: string) {
  return providerHost(endpoint) === "api.groq.com";
}

function supportsToolThinking(model: string, endpoint: string, stream: boolean) {
  const name = model.toLowerCase().split("/").pop() ?? "";
  const host = providerHost(endpoint);
  // Match documented direct APIs (not arbitrary gateways presenting similarly named models).
  if (host === "api.deepseek.com") return /^(?:deepseek-(?:flash|v4-(?:pro|flash)|v3\.2))(?:[-:]|$)/.test(name);
  if (!stream || !/^(?:dashscope(?:-intl|-us)?\.aliyuncs\.com|[a-z0-9-]+\.maas\.aliyuncs\.com)$/.test(host)) return false;
  return /^(?:qwen(?:4-max|3\.(?:5|6|7|8)-(?:max|plus|flash)))(?:-|$)/.test(name);
}

function resolvedProfile(model: string, fallback = "", endpoint = ""): ReasoningProfile {
  if (groqEndpoint(endpoint) && /(?:^|\/)qwen3\.8-27b$/i.test(model)) return effort("switch");
  return profile(model) ?? profile(fallback) ?? NONE;
}

export function reasoningCapability(model: string, fallback = "", endpoint = ""): ReasoningCapability {
  const { kind, levels } = resolvedProfile(model, fallback, endpoint);
  return { kind, levels };
}

export function thinkKind(model: string, label = ""): ThinkKind {
  return reasoningCapability(model, label).kind;
}

export function parseReasoningChoice(value: unknown): ReasoningChoice | undefined {
  return value === "off" || value === "auto" || value === "low" || value === "medium" ||
    value === "high" || value === "xhigh" || value === "max" ? value : undefined;
}

export function availableReasoning(capability: ReasoningCapability): ReasoningChoice[] {
  if (capability.kind === "never") return [];
  return ["auto", ...capability.levels, ...(capability.kind === "switch" ? ["off" as const] : [])];
}

export function effectiveReasoning(choice: ReasoningChoice, capability: ReasoningCapability): ReasoningChoice {
  if (capability.kind === "never") return choice === "off" ? "off" : "auto";
  if (choice === "auto") return choice;
  if (choice === "off") return capability.kind === "switch" ? choice : capability.levels[0] ?? "auto";
  const order: ReasoningLevel[] = [...STANDARD, "xhigh", "max"];
  return [...capability.levels].reverse().find((level) => order.indexOf(level) <= order.indexOf(choice)) ??
    capability.levels[0] ?? "auto";
}

const SMALLTALK =
  /^(?:привет|приветствую|здравствуй(?:те)?|добрый\s+(?:день|вечер|утро)|хай|hello|hi|hey|yo|ок|окей|okay|ok|спасибо|благодарю|thanks|thank you|пока|bye|да|нет|yes|no|ага|угу|понял|понятно|ясно|класс|круто|лол|ха+|👍|👋|🙏)[.!?\s…]*$/iu;

/** Easy turns stay quiet. A real question, code, math or a long prompt is worth a trace. */
export function wantsThought(text: string): boolean {
  const raw = text.replace(/\s+/g, " ").trim();
  if (!raw || SMALLTALK.test(raw)) return false;
  if (/(```|\bкод\b|\bcode\b|функц|алгоритм|сравни|почему|зачем|докажи|посчитай|вычисли|объясни|расскажи|разниц|\bexplain\b|\bwhy\b|\bhow\b|debug|ошибк|\bsql\b|regex|архитект|пошаг|\bплан\b|таблиц|формул|уравнен|разбер|проанализ|напиши|реализ|\bimplement\b)/i.test(raw)) return true;
  if (raw.length <= 28 && !/[?？]/.test(raw) && !/\d/.test(raw)) return false;
  if (raw.length > 160) return true;
  if (/[?？]/.test(raw) && raw.length > 36) return true;
  if (/\d+\s*[-+*/x×÷=]\s*\d+/.test(raw)) return true;
  return raw.length > 72;
}

export function reasoningFields(
  model: string, preference: boolean | ReasoningChoice, userText = "", fallback = "", tools = false, endpoint = "", stream = false,
): Record<string, unknown> {
  const capability = resolvedProfile(model, fallback, endpoint);
  if (capability.kind === "never") return {};
  const choice = effectiveReasoning(typeof preference === "boolean" ? (preference ? "auto" : "off") : preference, capability);
  if (capability.wire === "deepseek" && (choice === "off" || (tools && !supportsToolThinking(model, endpoint, stream)))) {
    return { thinking: { type: "disabled" } };
  }
  if (capability.wire === "qwen") {
    if (capability.kind === "always") return {};
    const enabled = choice !== "off" && (!tools || supportsToolThinking(model, endpoint, stream));
    const official = /\.aliyuncs\.com$/.test(providerHost(endpoint));
    return official ? { enable_thinking: enabled } : { enable_thinking: enabled, chat_template_kwargs: { enable_thinking: enabled } };
  }
  if (choice === "off") return { reasoning_effort: "none" };
  const hard = !userText || wantsThought(userText);
  const strongAuto = capability.wire === "deepseek" || (capability.kind === "always" && /^grok/i.test(model.split("/").pop()!));
  const automatic = hard ? (tools || strongAuto ? "high" : "medium") : "low";
  const picked = choice === "auto" ? automatic : choice;
  const level = effectiveReasoning(picked, capability);
  return capability.wire === "deepseek"
    ? { reasoning_effort: level, thinking: { type: "enabled" } }
    : { reasoning_effort: level };
}

export function applyChatReasoning(
  payload: Record<string, unknown>, model: string, catalog = "",
  settings?: { choice: ReasoningChoice; userText: string; endpoint?: string },
): Record<string, unknown> {
  // vvQuick: the thoughts have already arrived without an answer, so the second try does not think again.
  const { vvReason, vvUser, vvToolTurn, vvQuick, ...rest } = payload;
  const tools = Boolean(rest.tools || vvToolTurn);
  if (!settings && (tools || !("vvReason" in payload || "vvUser" in payload))) return rest;
  const choice = vvQuick === true ? "off" : settings?.choice ?? (vvReason === true ? "auto" : "off");
  const userText = settings?.userText ?? (typeof vvUser === "string" ? vvUser : "");
  const endpoint = settings?.endpoint ?? "";
  const trace = groqEndpoint(endpoint) && /(?:^|\/)gpt-oss-(?:20b|120b)$/i.test(model)
    ? { include_reasoning: choice !== "off" }
    : {};
  const fields = reasoningFields(model, choice, userText, catalog, tools, endpoint, rest.stream === true);
  if (tools && fields.thinking && providerHost(endpoint) === "api.deepseek.com" &&
      Array.isArray(rest.messages) && rest.messages.some((row) => row?.role === "assistant" && typeof row.reasoning_content !== "string")) {
    // In a tool-bearing request this direct API needs every prior assistant trace.
    // A restored chat may not have an exact trace; do not invent it or send an invalid request.
    fields.thinking = { type: "disabled" };
    delete fields.reasoning_effort;
  }
  return { ...rest, ...fields, ...trace };
}

/** One retry when a provider rejects the reasoning switch. Returns true if the body changed. */
export function softenReasoning(payload: Record<string, unknown>, errorText: string): boolean {
  const lower = errorText.toLowerCase();
  let changed = false;
  const effort = lower.includes("reasoning_effort") || lower.includes("reasoning effort") || lower.includes("reasoning.effort");
  if (effort && ("reasoning_effort" in payload || "reasoning" in payload)) {
    const unknown = /unknown|unrecognized|unexpected|extra inputs|additional propert|unsupported parameter/.test(lower);
    if (!unknown && payload.reasoning_effort === "none") payload.reasoning_effort = "low";
    else delete payload.reasoning_effort;
    delete payload.reasoning;
    changed = true;
  }
  if (lower.includes("include_reasoning") && "include_reasoning" in payload) {
    delete payload.include_reasoning;
    changed = true;
  }
  const thinking =
    lower.includes("enable_thinking") || lower.includes("chat_template") ||
    lower.includes("reasoning_content") || /\bthinking\b/.test(lower);
  if (thinking && ("thinking" in payload || "enable_thinking" in payload || "chat_template_kwargs" in payload)) {
    const unsupported = /unknown|unrecognized|unexpected|extra inputs|additional propert|unsupported parameter/.test(lower);
    // Some APIs default back to thinking-on when the field is omitted.
    if (!unsupported && (payload.thinking as { type?: string } | undefined)?.type === "enabled") {
      payload.thinking = { type: "disabled" };
      delete payload.reasoning_effort;
    } else delete payload.thinking;
    if (!unsupported && payload.enable_thinking === true) {
      payload.enable_thinking = false;
      if ("chat_template_kwargs" in payload) payload.chat_template_kwargs = { enable_thinking: false };
    } else {
      delete payload.enable_thinking;
      delete payload.chat_template_kwargs;
    }
    changed = true;
  }
  if ((effort || lower.includes("reasoning_content")) && Array.isArray(payload.messages)) {
    let stripped = false;
    payload.messages = payload.messages.map((item: unknown) => {
      if (!item || typeof item !== "object" || !("reasoning_content" in item)) return item;
      stripped = true;
      const copy = { ...(item as Record<string, unknown>) };
      delete copy.reasoning_content;
      return copy;
    });
    if (stripped) changed = true;
  }
  return changed;
}
