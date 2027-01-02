import { readRetryableChatFailure, type RetryableChatFailure } from "./chat-response-failure";
import { readFreeChatQuota, type FreeChatQuota } from "./free-chat-quota";
import { isChatReaction, type ChatReaction } from "./question-like";
import type { ReasoningChoice } from "@/lib/ai/reasoning";
import { chatMusic } from "@/lib/music/list-core";
import { cleanSearchSummary, type SearchSummary } from "./search-types";
import type { ChatFile, ChatTurn, Source, Usage } from "@/lib/ai/types";
import { isDiskPath } from "@/lib/social/disk-path";
import { getBearerToken } from "@/lib/auth/client";

export type StreamPayload = {
  scope?: "forge";
  kind: "builtin" | "custom";
  baseUrl: string;
  apiKey: string;
  extraHeaders: { name: string; value: string }[];
  nativeTools?: boolean;
  chatPath: string;
  model: string;
  imageModel?: string;
  messages: ChatTurn[];
  systemPrompt: string;
  temperature: number;
  maxTokens: number | null;
  mode?: "chat" | "image";
  webSearch?: boolean;
  scenario?: boolean;
  agentTask?: boolean;
  searchEngine?: "duck" | "tinyfish" | "freeserp";
  reasoning?: boolean;
  reasoningChoice?: ReasoningChoice;
  track?: { chatId: string; messageId: string };
  personaId?: string;
  toolNote?: string;
  stickerReplies?: boolean;
  voiceReplies?: "off" | "auto";
  timeZone?: string;
  mcp?: string[];
  diskAccess?: boolean;
  memory?: string[];
  memoryOn?: boolean;
  agent?: { autonomy: "auto" | "ask"; web: boolean; image: boolean; files: boolean };
};

type Handlers = {
  signal: AbortSignal;
  onDelta: (text: string) => void;
  onReaction?: (reaction: ChatReaction) => void;
  onVoice?: (file: ChatFile) => void;
  onVoicing?: () => void;
  /** The assistant has put music on: the player begins at once. */
  onMusic?: (music: NonNullable<ReturnType<typeof chatMusic>>) => void;
  onReason?: (text: string) => void;
  onUsage: (usage: Usage) => void;
  onLimit?: (remainingPct: number) => void;
  onMeta?: (meta: { truncated?: boolean }) => void;
  onError: (message: string, kind?: RetryableChatFailure) => void;
  onImage?: (url: string) => void;
  onSources?: (sources: Source[], search?: SearchSummary) => void;
  /** The request became a long background job. */
  onTask?: (id: string) => void;
  onStep?: (step: { id: string; tool: string; label: string; detail?: string; status: "running" | "done" | "error" }) => void;
  onMemory?: (entries: string[], revision?: number) => void;
};

export class FreeChatQuotaError extends Error {
  constructor(public readonly quota: FreeChatQuota, message: string) {
    super(message);
    this.name = "FreeChatQuotaError";
  }
}

export class ChatProviderFailure extends Error {
  constructor(public readonly kind: RetryableChatFailure, message: string) {
    super(message);
    this.name = "ChatProviderFailure";
  }
}

export async function streamChat(payload: StreamPayload, handlers: Handlers): Promise<void> {
  const headers = new Headers({ "content-type": "application/json", "x-vvvion-lang": typeof document === "undefined" ? "ru" : document.documentElement.lang });
  const token = getBearerToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const res = await fetch("/api/chat", {
    method: "POST",
    headers,
    credentials: "same-origin",
    body: JSON.stringify(payload),
    signal: handlers.signal,
  });

  if (!res.ok) {
    let message = "";
    let quota: FreeChatQuota | undefined;
    let transient: RetryableChatFailure | undefined;
    const raw = await res.text().catch(() => "");
    try {
      const body = JSON.parse(raw) as { message?: unknown; detail?: unknown; error?: unknown; quota?: unknown; kind?: unknown };
      if (res.status === 429 && res.headers.get("x-vvvion-free-chat-quota") === "1") quota = readFreeChatQuota(body?.quota);
      if (res.headers.get("x-vvvion-chat") === "1" && [502, 503, 504].includes(res.status)) transient = readRetryableChatFailure(body?.kind);
      const nested = body?.error;
      const detail = typeof body?.message === "string" ? body.message
        : typeof nested === "string" ? nested
        : nested && typeof nested === "object" && "message" in nested && typeof nested.message === "string" ? nested.message : "";
      message = [detail, typeof body?.detail === "string" ? body.detail : ""].filter(Boolean).join("\n").trim().slice(0, 500);
    } catch { /* An HTML gateway denial is not an application JSON error. */ }
    if (!message) {
      const handled = res.headers.get("x-vvvion-chat") === "1";
      message = res.status === 401 ? "Сессия истекла. Войдите в аккаунт снова."
        : res.status === 403 ? (handled ? "Доступ к чату отклонён. Проверьте вход в аккаунт и подписку."
          : "Соединение отклонено до обработки чата (403). Обновите страницу и повторите отправку.")
        : `Не удалось выполнить запрос (${res.status}).`;
    }

    if (quota) throw new FreeChatQuotaError(quota, message);
    if (transient) throw new ChatProviderFailure(transient, message);
    throw new Error(message);
  }

  if (!res.body) throw new ChatProviderFailure("empty", "Пустой ответ провайдера");

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let completed = false;
  let failed = false;
  function consume(raw: string) {
    if (completed) return;
    const event = parseEvent(raw, handlers);
    if (event === "done") completed = true;
    if (event === "error") failed = true;
  }

  try {
  while (!completed && !failed) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    buffer = buffer.replace(/\r\n/g, "\n");
    let split = buffer.indexOf("\n\n");
    while (split >= 0) {
      const raw = buffer.slice(0, split);
      buffer = buffer.slice(split + 2);
      consume(raw);
      split = buffer.indexOf("\n\n");
    }
  }
  if (buffer.trim()) consume(buffer);
  if (!completed && !failed && !handlers.signal.aborted) throw new TypeError("Соединение прервано до завершения ответа");
  } finally { await reader.cancel().catch(() => undefined); }
}

function parseEvent(raw: string, handlers: Handlers) {
  let event = "message";
  let data = "";
  for (const line of raw.split("\n")) {
    if (line.startsWith("event:")) event = line.slice(6).trim();
    else if (line.startsWith("data:")) data += line.slice(5).trim();
  }
  if (!data) return;
  let json: { file?: ChatFile; reaction?: unknown; text?: string; message?: string; detail?: string; kind?: unknown; terminal?: boolean; usage?: Usage; truncated?: boolean; url?: string; sources?: Source[]; search?: SearchSummary; remainingPct?: number; id?: string; tool?: string; label?: string; status?: "running" | "done" | "error"; entries?: string[]; revision?: number };
  try {
    json = JSON.parse(data) as typeof json;
  } catch {
    return;
  }
  if (!json || typeof json !== "object") return;
  if (event === "delta" && json.text) handlers.onDelta(json.text);
  else if (event === "reaction" && isChatReaction(json.reaction)) handlers.onReaction?.(json.reaction);
  else if (event === "voice" && json.file?.kind === "audio" && json.file.mime === "audio/ogg" && typeof json.file.url === "string" && isDiskPath(json.file.url) &&
      typeof json.file.id === "string" && Number.isSafeInteger(json.file.size) && json.file.size! > 0 && json.file.size! <= 2 * 1024 * 1024)
    handlers.onVoice?.({ id: json.file.id, name: "voice.ogg", mime: "audio/ogg", kind: "audio", size: json.file.size, url: json.file.url });
  else if (event === "voicing") handlers.onVoicing?.();
  else if (event === "music") { const music = chatMusic(json); if (music) handlers.onMusic?.(music); }
  else if (event === "reason" && json.text) handlers.onReason?.(json.text);
  else if (event === "usage" && json.usage) handlers.onUsage(json.usage);
  else if (event === "limit" && typeof json.remainingPct === "number") handlers.onLimit?.(json.remainingPct);
  else if (event === "meta" && json.truncated) handlers.onMeta?.({ truncated: true });
  else if (event === "error" && json.message) {
    const detail = typeof json.detail === "string" ? json.detail.trim() : "";
    handlers.onError(detail ? `${json.message}\n${detail}` : json.message, json.terminal === true ? undefined : readRetryableChatFailure(json.kind));
  }
  else if (event === "image" && json.url) handlers.onImage?.(json.url);
  else if (event === "sources" && Array.isArray(json.sources)) handlers.onSources?.(json.sources, cleanSearchSummary(json.search));
  else if (event === "step" && json.id && json.label && json.status) handlers.onStep?.({ id: json.id, tool: json.tool || "", label: json.label, detail: json.detail, status: json.status });
  else if (event === "task" && typeof (json as { id?: unknown }).id === "string") handlers.onTask?.((json as { id: string }).id);
  else if (event === "memory" && Array.isArray(json.entries)) handlers.onMemory?.(json.entries.filter((item): item is string => typeof item === "string"), typeof json.revision === "number" ? json.revision : undefined);
  return event === "error" && !json?.message ? undefined : event;
}

export type ModelsResult = {
  ok: boolean;
  models: string[];
  message?: string;
};

export async function requestModels(input: {
  kind: "builtin" | "custom";
  baseUrl: string;
  apiKey: string;
  extraHeaders: { name: string; value: string }[];
  nativeTools?: boolean;
}): Promise<ModelsResult> {
  const res = await fetch("/api/models", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
  const body = (await res.json()) as ModelsResult;
  if (!res.ok && body.ok !== false) {
    return { ok: false, models: [], message: `Ошибка ${res.status}` };
  }
  return body;
}
