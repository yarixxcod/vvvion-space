import { VOICE_PROMPT } from "@/lib/ai/voice-turn";
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { handleChat, stopChatRun } from "@/lib/ai/proxy.server";
import { checkChatRate } from "@/lib/ai/chat-rate.server";
import { ACCOUNT_REQUIRED_MESSAGE } from "@/lib/ai/guest-limit";
import { getSql } from "@/lib/db";
import { clientAddress } from "@/lib/mirror-identity.server";
import { assertActive } from "@/lib/social/access";
import { mobileActor, mobileErrorReply, mobileJson, mobileMutationAllowed } from "./http.server";
import { adaptChatStream, MobileReplay } from "./chat-stream.ts";
import { memoryFor, readAiSettings } from "@/lib/ai/ai-settings.server";
import { readAssistantName } from "@/lib/ai/assistant-name.server";
import { DEFAULT_NAME } from "@/lib/ai/defaults";
import { failTurn, openTurn } from "./ai.server";
import { parseReasoningChoice, type ReasoningChoice } from "@/lib/ai/reasoning";
import { pluginNote } from "@/lib/ai/calc";

const GUEST = "__Host-vvvion_mobile_guest";
const QUOTA = "vvvion_guest";
const IDENT = /^[A-Za-z0-9-]{8,80}$/;
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const GUEST_TOKEN = /^[a-f0-9]{48}$/;
const KEY = /^[A-Za-z0-9._:-]{8,128}$/;
const MODEL = /^[A-Za-z0-9._:/-]{1,120}$/;
const MAX_BODY_BYTES = 320_000;
/** Pictures travel inside the request. The phone makes them smaller first. */
const MAX_IMAGE_BODY_BYTES = 3_400_000;
const IMAGE = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
const MAX_RUNS = 42;
const MAX_ACTIVE = 16;
const MAX_OWNER_ACTIVE = 3;
const REPLAY_MS = 10 * 60_000;
/** A little longer than the chat itself allows, so that the reason of the end comes from the chat. */
const RUN_MS = 16 * 60_000;
const utf = new TextDecoder("utf-8", { fatal: true });

type ChatInput = {
  model: string;
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  timeZone?: string;
  chatId?: string;
  messageId?: string;
  agent?: { autonomy: "auto" | "ask"; web: boolean; image: boolean; files: boolean; fallback?: boolean };
  webSearch?: true;
  searchEngine?: "tinyfish" | "duck" | "freeserp";
  /** Pictures for the last question. */
  images?: string[];
  /** Files uploaded with /circle/upload (scope "chat"): the server reads their text. */
  files?: string[];
  /** Keep the conversation in the account, so the site and other devices show it. */
  save?: true;
  /** The kind of answer: a picture, a script or a long job of the agent. An ordinary answer has none. */
  format?: "image" | "scenario" | "job";
  imageModel?: string;
  reasoning?: ReasoningChoice;
  persona?: string;
  /** The answer will be spoken in a call: short and without marks. */
  voice?: true;
  /** The model may ask back with a card. */
  ask?: true;
  /** Send the thoughts of the model too. */
  trace?: true;
};

type Scope = { digest: string; userId: string | null; guestQuota?: string; cookies: string[] };
type Run = {
  replay: MobileReplay;
  fingerprint: string;
  owner: string;
  chatId?: string;
  messageId: string;
  stop: AbortController;
  /** The account whose saved chat receives this answer. */
  savedFor?: string;
  finishedAt?: number;
};

const runs = new Map<string, Run>();
const reserved = new Map<string, number>();
const activeChats = new Map<string, Run>();
let cleanupAt = 0;
let digestSecret: Promise<string> | undefined;

function cookie(request: Request, key: string, guard: RegExp) {
  for (const raw of (request.headers.get("cookie") ?? "").split(";")) {
    const [name, value] = raw.trim().split("=", 2);
    if (name === key && guard.test(value ?? "")) return value;
  }
}
function cookieLine(name: string, value: string) {
  return `${name}=${value}; Path=/; Max-Age=31536000; Secure; HttpOnly; SameSite=Lax`;
}
function hash(value: string) {
  return createHash("sha256").update(value).digest("hex");
}
async function ownerDigest(principal: string) {
  digestSecret ??= (async () => {
    const configured = process.env.BETTER_AUTH_SECRET?.trim() || process.env.CHAT_RATE_LIMIT_KEY?.trim();
    if (configured) return configured;
    const sql = await getSql();
    const [row] = await sql<{ key: string }>`select key from chat_rate_key where id = true`;
    if (!row?.key) throw new Error("mobile_chat_key_missing");
    return row.key;
  })().catch(error => { digestSecret = undefined; throw error; });
  return createHmac("sha256", await digestSecret).update("vvvion.mobile.chat.owner\0" + principal).digest("hex");
}
async function scopeFor(request: Request, createGuest: boolean): Promise<Scope | null> {
  const actor = await mobileActor(request);
  if (actor) {
    await assertActive(actor.id);
    return { digest: await ownerDigest("account:" + actor.id), userId: actor.id, cookies: [] };
  }
  if (request.headers.has("authorization")) return null;
  const token = cookie(request, GUEST, GUEST_TOKEN);
  const old = cookie(request, QUOTA, UUID);
  if ((!token || !old) && !createGuest) return null;
  const minted = token ?? randomBytes(24).toString("hex");
  const guestQuota = old ?? randomUUID();
  return {
    digest: await ownerDigest("guest:" + minted + ":" + guestQuota),
    userId: null,
    guestQuota,
    cookies: [...(!token ? [cookieLine(GUEST, minted)] : []), ...(!old ? [cookieLine(QUOTA, guestQuota)] : [])],
  };
}

async function bodyJson(request: Request): Promise<unknown> {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") || "")) return null;
  // Only an account may send pictures; the token itself is checked before anything starts.
  const cap = /^Bearer \S/i.test(request.headers.get("authorization") ?? "") ? MAX_IMAGE_BODY_BYTES : MAX_BODY_BYTES;
  if (Number(request.headers.get("content-length")) > cap) return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) return JSON.parse(utf.decode(Buffer.concat(chunks, size)));
      size += part.value.byteLength;
      if (size > cap) return null;
      chunks.push(part.value);
    }
  } catch { return null; }
  finally { void reader.cancel().catch(() => undefined); reader.releaseLock(); }
}
function parseChat(raw: unknown): ChatInput | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  if ((row.kind != null && row.kind !== "builtin") || (row.stream != null && row.stream !== true) ||
    (row.mode != null && row.mode !== "chat") || typeof row.model !== "string" || !MODEL.test(row.model) ||
    !Array.isArray(row.messages) || row.messages.length < 1 || row.messages.length > 32) return null;
  const messages: ChatInput["messages"] = [];
  for (const m of row.messages) {
    if (!m || (m.role !== "user" && m.role !== "assistant") || typeof m.content !== "string" || m.content.length > 24_000 || !m.content.trim()) return null;
    messages.push({ role: m.role, content: m.content });
  }
  if (messages.at(-1)?.role !== "user") return null;
  const track = row.track && typeof row.track === "object" ? row.track as Record<string, unknown> : {};
  const chatId = row.chatId ?? track.chatId;
  const messageId = row.messageId ?? track.messageId;
  if ((chatId != null && (typeof chatId !== "string" || !IDENT.test(chatId))) ||
      (messageId != null && (typeof messageId !== "string" || !IDENT.test(messageId)))) return null;
  if (row.timeZone != null && (typeof row.timeZone !== "string" || row.timeZone.length > 100)) return null;
  const rawAgent = row.agent;
  if (rawAgent != null && (!rawAgent || typeof rawAgent !== "object" || Array.isArray(rawAgent))) return null;
  const agent = rawAgent as Record<string, unknown> | undefined;
  if (agent && ((agent.autonomy != null && agent.autonomy !== "auto" && agent.autonomy !== "ask") ||
    [agent.web, agent.image, agent.files, agent.fallback].some(value => value != null && typeof value !== "boolean"))) return null;
  const images = row.images ?? [];
  const files = row.files ?? [];
  if (!Array.isArray(images) || images.length > 4 || images.some((item) => typeof item !== "string" || item.length > 1_500_000 || !IMAGE.test(item))) return null;
  if (!Array.isArray(files) || files.length > 6 || files.some((item) => typeof item !== "string" || !UUID.test(item))) return null;
  const engine = row.searchEngine;
  if (engine != null && engine !== "tinyfish" && engine !== "duck" && engine !== "freeserp") return null;
  const format = row.format;
  if (format != null && format !== "image" && format !== "scenario" && format !== "job") return null;
  if (row.imageModel != null && (typeof row.imageModel !== "string" || !MODEL.test(row.imageModel))) return null;
  if (row.persona != null && (typeof row.persona !== "string" || !/^[a-z0-9_-]{1,60}$/i.test(row.persona))) return null;
  const reasoning = parseReasoningChoice(row.reasoning);
  if (row.reasoning != null && !reasoning) return null;
  return {
    model: row.model,
    messages,
    timeZone: typeof row.timeZone === "string" ? row.timeZone : undefined,
    chatId: typeof chatId === "string" ? chatId : undefined,
    messageId: typeof messageId === "string" ? messageId : undefined,
    agent: agent ? { autonomy: agent.autonomy === "ask" ? "ask" : "auto", web: agent.web !== false,
      image: agent.image !== false, files: agent.files === true, fallback: agent.fallback !== false } : undefined,
    webSearch: row.webSearch === true ? true : undefined,
    searchEngine: engine ?? undefined,
    // Absent when unused: the fingerprint of an ordinary request stays the same.
    ...(images.length ? { images: images as string[] } : {}),
    ...(files.length ? { files: files as string[] } : {}),
    ...(row.save === true && typeof chatId === "string" ? { save: true as const } : {}),
    ...(format ? { format } : {}),
    ...(typeof row.imageModel === "string" ? { imageModel: row.imageModel } : {}),
    ...(reasoning && reasoning !== "auto" ? { reasoning } : {}),
    ...(typeof row.persona === "string" ? { persona: row.persona } : {}),
    ...(row.ask === true ? { ask: true as const } : {}),
    ...(row.trace === true ? { trace: true as const } : {}),
    ...(row.voice === true ? { voice: true as const } : {}),
  };
}

async function claim(owner: string, key: string, operation: "chat" | "stop", fingerprint: string) {
  const sql = await getSql();
  const inserted = await sql`
    insert into mobile_chat_keys as m (owner_digest, key_digest, operation, fingerprint, expires_at)
    values (${owner}, ${key}, ${operation}, ${fingerprint}, statement_timestamp() + interval '24 hours')
    on conflict (owner_digest, key_digest, operation) do update
      set fingerprint = excluded.fingerprint, expires_at = excluded.expires_at
      where m.expires_at <= statement_timestamp()
    returning fingerprint
  `;
  if (Date.now() >= cleanupAt) {
    cleanupAt = Date.now() + 60_000;
    void sql`
      with expired as (
        select owner_digest, key_digest, operation from mobile_chat_keys
        where expires_at <= statement_timestamp() order by expires_at limit 512 for update skip locked
      ) delete from mobile_chat_keys m using expired e
      where m.owner_digest = e.owner_digest and m.key_digest = e.key_digest and m.operation = e.operation
    `.catch(() => undefined);
  }
  if (inserted.length) return "claimed" as const;
  const [existing] = await sql<{ fingerprint: string }>`
    select fingerprint from mobile_chat_keys where owner_digest = ${owner} and key_digest = ${key} and operation = ${operation}
  `;
  return existing?.fingerprint === fingerprint ? "same" as const : "conflict" as const;
}

function readLastEvent(request: Request) {
  const value = request.headers.get("last-event-id");
  if (value === null) return;
  const m = /^([a-f0-9-]{36})\.(\d{1,8})$/.exec(value);
  if (!m || !UUID.test(m[1])) return false as const;
  return { runId: m[1], after: Number(m[2]) };
}
function sweep(now: number) {
  for (const [key, run] of runs) {
    if (run.finishedAt !== undefined && now - run.finishedAt >= REPLAY_MS) runs.delete(key);
  }
  if (runs.size < MAX_RUNS) return;
  for (const [key, run] of runs) {
    if (run.finishedAt !== undefined) runs.delete(key);
    if (runs.size < MAX_RUNS) break;
  }
}
function sseHeaders(scope: Scope, id: string, elapsed: number) {
  const headers = new Headers({
    "cache-control": "private, no-store, no-transform",
    "content-type": "text/event-stream; charset=utf-8",
    "x-accel-buffering": "no",
    "vary": "Cookie, Authorization, X-VVVion-App",
    "x-content-type-options": "nosniff",
    "x-vvvion-stream-id": id,
    "x-vvvion-ms": String(Math.max(0, elapsed)),
  });
  for (const value of scope.cookies) headers.append("set-cookie", value);
  return headers;
}
function streamResponse(request: Request, scope: Scope, run: Run, after: number, started: number) {
  return new Response(run.replay.subscribe(after, request.signal), { headers: sseHeaders(scope, run.replay.id, Date.now() - started) });
}
function errorText(status: number) {
  if (status === 401) return { code: "unauthorized", message: "Нужен аккаунт." };
  if (status === 403) return { code: "forbidden", message: "Эта модель недоступна для аккаунта." };
  if (status === 429) return { code: "rate_limited", message: "Лимит запросов исчерпан. Попробуйте позже." };
  if (status >= 400 && status < 500) return { code: "bad_request", message: "Модель не приняла запрос." };
  return { code: "busy", message: "Модель временно недоступна." };
}

async function produce(run: Run, input: ChatInput, request: Request, scope: Scope, messageId: string) {
  const signal = AbortSignal.any([run.stop.signal, AbortSignal.timeout(RUN_MS)]);
  const headers = new Headers(request.headers);
  headers.delete("content-length");
  headers.delete("last-event-id");
  headers.delete("idempotency-key");
  if (scope.guestQuota) headers.set("cookie", `${QUOTA}=${scope.guestQuota}`);
  let turn: Awaited<ReturnType<typeof openTurn>> | null = null;
  try {
    if (scope.userId && (input.save || input.images || input.files)) turn = await openTurn(scope.userId, input, messageId);
  } catch (error) {
    run.replay.write({ event: "error", data: { code: "bad_request", message: error instanceof Error && /^[А-ЯЁ]/.test(error.message) ? error.message.slice(0, 180) : "Не удалось подготовить вопрос." } });
    run.replay.finish(messageId, false);
    run.finishedAt = Date.now();
    if (run.chatId && activeChats.get(run.owner + ":" + run.chatId) === run) activeChats.delete(run.owner + ":" + run.chatId);
    return;
  }
  if (turn?.saved) run.savedFor = scope.userId!;
  // The same assistant as on the site: its name, the instructions of the person and what it remembers.
  const [own, alias, memory] = scope.userId ? await Promise.all([
    readAiSettings(scope.userId).catch(() => null), readAssistantName(scope.userId, scope.userId).catch(() => null), memoryFor(scope.userId, input.chatId),
  ]) : [null, null, { on: false, texts: [] as string[] }];
  const wantVoice = Boolean(own?.voice && turn?.saved && !input.voice && !input.format && !input.webSearch && !input.images && !input.files);
  const note = [
    input.voice ? VOICE_PROMPT : input.ask && input.format !== "image" ? pluginNote({ calc: false, clock: false, brief: false, translate: false, ask: true }, input.messages.at(-1)!.content) : "",
    alias && alias.toLowerCase() !== DEFAULT_NAME.toLowerCase() ? `Если спрашивают, как тебя зовут, назови пользовательский псевдоним как текст: ${JSON.stringify(alias)}.` : "",
  ].filter(Boolean).join("\n\n");
  const body = JSON.stringify({
    kind: "builtin", mode: input.format === "image" && scope.userId ? "image" : "chat", model: input.model, messages: turn?.messages ?? input.messages,
    ...(turn?.saved ? { track: { chatId: input.chatId, messageId } } : {}),
    timeZone: input.timeZone, webSearch: input.webSearch, searchEngine: input.searchEngine,
    ...(input.imageModel ? { imageModel: input.imageModel } : {}),
    ...(input.reasoning ? { reasoningChoice: input.reasoning } : {}),
    ...(input.format === "scenario" ? { scenario: true } : {}),
    // An app that asks for the trace knows the card of a job with its forms.
    ...(turn?.saved && input.trace && !input.voice ? { nativeJobs: true } : {}),
    ...(input.voice ? { agentTask: false } : input.format === "job" && scope.userId ? { agentTask: true } : {}),
    ...(input.persona && scope.userId ? { personaId: input.persona } : {}),
    ...(note ? { toolNote: note } : {}),
    ...(own?.prompt ? { systemPrompt: own.prompt } : {}),
    ...(memory.on && input.format !== "image" ? { memory: memory.texts, memoryOn: true } : {}),
    ...(wantVoice ? { voiceReplies: "auto" } : {}),
    // The app draws stickers itself; a spoken answer, a picture and a document have no place for them.
    ...(!input.voice && !input.format ? { stickerReplies: true } : {}),
    agent: {
      autonomy: input.agent?.autonomy ?? "auto",
      web: input.agent?.web ?? true,
      image: Boolean(scope.userId && input.agent?.image !== false),
      files: Boolean(scope.userId && input.agent?.files),
      fallback: input.agent?.fallback !== false,
    },
  });
  // The saved answer must never stay "being written" after the run is over.
  const giveUp = async (reason: { code: string; message: string }) => {
    if (run.stop.signal.aborted) return;
    run.replay.write({ event: "error", data: reason });
    if (turn?.saved && scope.userId) await failTurn(scope.userId, input.chatId!, messageId, reason.message);
  };
  const late = { code: "busy", message: "Модель слишком долго думала и не успела ответить. Попробуйте ещё раз или выберите другую модель." };
  try {
    signal.throwIfAborted();
    const child = new Request(request.url, { method: "POST", headers, body, signal });
    const answer = await handleChat(child, { mobileActorId: scope.userId });
    if (!answer.ok || !answer.body || !answer.headers.get("content-type")?.includes("text/event-stream")) {
      let denied = errorText(answer.status);
      if (answer.status === 403 && !scope.userId) {
        const payload = await answer.json().catch(() => null);
        if (payload?.code === "account_required") denied = { code: "forbidden", message: ACCOUNT_REQUIRED_MESSAGE };
      } else void answer.body?.cancel().catch(() => undefined);
      await giveUp(denied);
    } else {
      const complete = await adaptChatStream(answer.body, frame => run.replay.write(frame), signal, Boolean(input.trace && scope.userId));
      if (!complete) await giveUp({ code: "busy", message: "Связь с моделью прервалась. Попробуйте ещё раз." });
    }
  } catch {
    await giveUp(signal.aborted ? late : errorText(503));
  } finally {
    run.replay.finish(messageId, run.stop.signal.aborted);
    run.finishedAt = Date.now();
    if (run.chatId && activeChats.get(run.owner + ":" + run.chatId) === run) activeChats.delete(run.owner + ":" + run.chatId);
  }
}

function unauthorizedAccount(error: unknown) {
  return error instanceof Error && /^(?:Аккаунт заблокирован|Аккаунт временно ограничен)$/.test(error.message);
}

export async function mobileChat(request: Request) {
  const started = Date.now();
  if (!mobileMutationAllowed(request)) return mobileErrorReply(request, 403, "Этот источник не разрешён для мобильного API.");
  const key = request.headers.get("idempotency-key") ?? "";
  const last = readLastEvent(request);
  if (!KEY.test(key) || last === false) return mobileErrorReply(request, 400, "Нужен корректный Idempotency-Key и Last-Event-ID.");
  const input = parseChat(await bodyJson(request));
  if (!input) return mobileErrorReply(request, 400, "Ожидаются название модели и до 32 непустых текстовых сообщений.");
  try {
    const scope = await scopeFor(request, !last);
    if (!scope) return mobileErrorReply(request, last ? 404 : 401, last ? "Поток не найден." : "Недействительная сессия.");
    const keyHash = hash(key);
    const digest = scope.digest + ":" + keyHash;
    const fingerprint = await ownerDigest("chat-request:" + JSON.stringify(input));
    const existing = runs.get(digest);
    if (existing && (existing.finishedAt === undefined || Date.now() - existing.finishedAt < REPLAY_MS)) {
      if (existing.fingerprint !== fingerprint) return mobileErrorReply(request, 409, "Этот ключ уже использован для другого запроса.");
      if (last && last.runId !== existing.replay.id) return mobileErrorReply(request, 404, "Поток не найден.");
      const after = last?.after ?? 0;
      if (!existing.replay.canReplay(after)) return mobileErrorReply(request, 404, "Окно восстановления потока истекло.");
      return streamResponse(request, scope, existing, after, started);
    }
    if (last) return mobileErrorReply(request, 404, "Окно восстановления потока истекло.");
    const addr = clientAddress(request, "local").slice(0, 100);
    const rate = await checkChatRate("mobile-chat-start:" + (scope.userId ? scope.digest : addr), 40);
    if (rate !== 200) return mobileErrorReply(request, rate, errorText(rate).message);
    sweep(Date.now());
    if (runs.size >= MAX_RUNS || [...runs.values()].filter(run => run.finishedAt === undefined).length + [...reserved.values()].reduce((a, b) => a + b, 0) >= MAX_ACTIVE ||
      [...runs.values()].filter(run => run.owner === scope.digest && run.finishedAt === undefined).length + (reserved.get(scope.digest) ?? 0) >= MAX_OWNER_ACTIVE) {
      return mobileErrorReply(request, 503, "Слишком много одновременных запросов. Попробуйте позже.");
    }
    const handle = input.chatId ? scope.digest + ":" + input.chatId : "";
    if (handle && activeChats.has(handle)) return mobileErrorReply(request, 409, "В этом чате уже идёт ответ.");
    reserved.set(scope.digest, (reserved.get(scope.digest) ?? 0) + 1);
    try {
      // Before the first Set-Cookie is delivered there is no guest principal
      // on retries. Reserve an anonymous bootstrap key without storing or
      // exposing the first actor, so header loss cannot rerun the model.
      if (scope.cookies.length) {
        const boot = await claim(await ownerDigest("bootstrap:" + keyHash), keyHash, "chat", fingerprint);
        if (boot !== "claimed") return mobileErrorReply(request, 409, "Этот гостевой запрос уже принят. Повторный запуск в течение 24 часов не выполняется.");
      }
      const receipt = await claim(scope.digest, keyHash, "chat", fingerprint);
      if (receipt === "same") {
        const raced = runs.get(digest);
        if (raced?.replay.canReplay(0)) return streamResponse(request, scope, raced, 0, started);
        return mobileErrorReply(request, 409, "Этот запрос уже принят. Повторный запуск в течение 24 часов не выполняется.");
      }
      if (receipt === "conflict" || (handle && activeChats.has(handle))) return mobileErrorReply(request, 409, "Этот запрос уже используется.");
      const run: Run = { replay: new MobileReplay(randomUUID()), fingerprint, owner: scope.digest, chatId: input.chatId,
        messageId: input.messageId ?? randomUUID(), stop: new AbortController() };
      runs.set(digest, run);
      if (handle) activeChats.set(handle, run);
      const response = streamResponse(request, scope, run, 0, started);
      // Start independently of delivery; do not infer again after disconnect.
      void produce(run, input, request, scope, run.messageId);
      return response;
    } finally {
      const left = (reserved.get(scope.digest) ?? 1) - 1;
      if (left > 0) reserved.set(scope.digest, left);
      else reserved.delete(scope.digest);
    }
  } catch (error) {
    return unauthorizedAccount(error) ? mobileErrorReply(request, 403, "Доступ ограничен.") : mobileErrorReply(request, 503, "Не удалось открыть поток чата.");
  }
}

export async function mobileChatStop(request: Request) {
  if (!mobileMutationAllowed(request)) return mobileErrorReply(request, 403, "Этот источник не разрешён для мобильного API.");
  const key = request.headers.get("idempotency-key") ?? "";
  const input = await bodyJson(request);
  const chatId = input && typeof input === "object" ? (input as { chatId?: unknown }).chatId : undefined;
  if (!KEY.test(key) || typeof chatId !== "string" || !IDENT.test(chatId)) {
    return mobileErrorReply(request, 400, "Нужен корректный chatId и Idempotency-Key.");
  }
  try {
    const scope = await scopeFor(request, false);
    if (!scope) return mobileErrorReply(request, 401, "Нужен аккаунт или мобильная гостевая сессия.");
    const addr = clientAddress(request, "local").slice(0, 100);
    const rate = await checkChatRate("mobile-chat-stop:" + (scope.userId ? scope.digest : addr), 90);
    if (rate !== 200) return mobileErrorReply(request, rate, errorText(rate).message);
    const target = activeChats.get(scope.digest + ":" + chatId);
    const receipt = await claim(scope.digest, hash(key), "stop", await ownerDigest("stop-request:" + chatId));
    if (receipt === "conflict") return mobileErrorReply(request, 409, "Этот ключ уже использован для другого запроса.");
    if (receipt === "claimed" && target) {
      if (target.savedFor) stopChatRun(target.savedFor, chatId);
      target.stop.abort();
      target.replay.finish(target.messageId, true);
    }
    return mobileJson(request, { ok: true });
  } catch (error) {
    return unauthorizedAccount(error) ? mobileErrorReply(request, 403, "Доступ ограничен.") : mobileErrorReply(request, 503, "Не удалось остановить чат.");
  }
}
