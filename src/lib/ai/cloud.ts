import { readFreeChatQuota } from "./free-chat-quota";
import { chatReactions, isChatReaction, type ChatReaction } from "./question-like";
import { cleanSearchSummary, type SearchSummary } from "./search-types";
import { createServerFn, createServerOnlyFn } from "@tanstack/react-start";
import { getSql, withTransaction } from "@/lib/db";
import { fitsCloudChat, MAX_CLOUD_MESSAGE_CONTENT } from "./cloud-budget";
import { authMiddleware } from "@/lib/auth/middleware";
import type { Chat, ChatFile, ChatMessage, Source } from "@/lib/ai/types";
import { joinGone, mergeMessages } from "./chat-merge";
import { isDiskPath } from "@/lib/social/disk-path";

const MAX_CHATS = 80;
const chatSeal = createServerOnlyFn(() => import("@/lib/ai/chat-seal.server"));

function keepImageUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  if (isDiskPath(value)) return value;
  if (value.startsWith("data:image/") && value.length > 32 && value.length < 2_400_000) return value;
  if (value.startsWith("https://") && value.length <= 8000) return value;
  return undefined;
}

function asId(value: unknown): string {
  if (typeof value !== "string") throw new Error("Диалог не найден");
  const id = value.trim();
  if (!/^[A-Za-z0-9-]{8,80}$/.test(id)) throw new Error("Диалог не найден");
  return id;
}

function asMessage(value: unknown): ChatMessage | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Partial<ChatMessage>;
  if (raw.role !== "user" && raw.role !== "assistant") return null;
  if (typeof raw.id !== "string" || !raw.id.trim()) return null;
  const content = typeof raw.content === "string" ? raw.content : "";
  const createdAt = typeof raw.createdAt === "number" && Number.isFinite(raw.createdAt) ? raw.createdAt : Date.now();
  const message: ChatMessage = {
    id: raw.id.slice(0, 80),
    role: raw.role,
    content,
    createdAt,
  };
  if (typeof raw.model === "string") message.model = raw.model.slice(0, 80);
  if (typeof raw.modelLabel === "string" && raw.modelLabel.trim()) message.modelLabel = raw.modelLabel.trim().slice(0, 48);
  if (typeof raw.providerName === "string") message.providerName = raw.providerName.slice(0, 48);
  if (typeof raw.error === "string") message.error = raw.error.slice(0, 500);
  if (raw.liked === true) message.liked = true;
  if (raw.praised === true) message.praised = true;
  const reactions = chatReactions(raw.reactions);
  if (reactions.length) message.reactions = reactions;
  if (raw.role === "assistant") {
    if (message.error) message.freeQuota = readFreeChatQuota(raw.freeQuota);
    if (isChatReaction(raw.modelReaction)) message.modelReaction = raw.modelReaction;
    if (typeof raw.replyToUserId === "string" && /^[A-Za-z0-9-]{8,80}$/.test(raw.replyToUserId)) message.replyToUserId = raw.replyToUserId;
  }
  if (raw.stopped) message.stopped = true;
  if (raw.truncated) message.truncated = true;
  if (raw.live) message.live = true;
  if (typeof raw.sync === "number" && Number.isFinite(raw.sync)) message.sync = raw.sync;
  if (raw.image) message.image = true;
  if (raw.web) message.web = true;
  if (raw.scenario === true) message.scenario = true;
  if (raw.role === "user" && raw.job === true) message.job = true;
  if (raw.role === "assistant" && typeof raw.taskId === "string" && /^[a-f0-9-]{36}$/.test(raw.taskId)) message.taskId = raw.taskId;
  if (raw.calc) message.calc = true;
  if (raw.clock) message.clock = true;
  if (raw.brief) message.brief = true;
  if (raw.translate) message.translate = true;
  const imageUrl = keepImageUrl(raw.imageUrl);
  if (imageUrl) message.imageUrl = imageUrl;
  message.search = cleanSearchSummary(raw.search);
  if (Array.isArray(raw.sources)) {
    const sources = raw.sources.slice(0, 6).flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const source = item as Partial<Source>;
      const title = typeof source.title === "string" ? source.title.slice(0, 160) : "";
      const url = typeof source.url === "string" ? source.url.slice(0, 1800) : "";
      const snippet = typeof source.snippet === "string" ? source.snippet.slice(0, 600) : "";
      if (!title || !/^https?:\/\//.test(url)) return [];
      return [{ title, url, snippet, engine: source.engine, publishedAt: typeof source.publishedAt === "string" ? source.publishedAt.slice(0, 40) : undefined }];
    });
    if (sources.length) message.sources = sources;
  }
  if (Array.isArray(raw.files)) {
    const files = raw.files.slice(0, 10).flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const file = item as Partial<ChatFile>;
      const name = typeof file.name === "string" ? file.name.slice(0, 80) : "";
      if (!name || (file.kind !== "image" && file.kind !== "text" && file.kind !== "audio" && file.kind !== "file")) return [];
      const next: ChatFile = {
        id: typeof file.id === "string" ? file.id.slice(0, 80) : name,
        name,
        mime: typeof file.mime === "string" ? file.mime.slice(0, 80) : "",
        kind: file.kind,
      };
      if (typeof file.size === "number" && Number.isFinite(file.size)) next.size = Math.round(file.size);
      if (typeof file.url === "string" && (isDiskPath(file.url) || file.url.startsWith("/api/circle-file/"))) next.url = file.url.slice(0, 180);
      if (typeof file.text === "string" && file.text) next.text = file.text.slice(0, 8_000);
      if (
        file.kind === "image" &&
        typeof file.dataUrl === "string" &&
        file.dataUrl.startsWith("data:image/") &&
        file.dataUrl.length < 180_000
      ) {
        next.dataUrl = file.dataUrl;
      }
      if (file.kind === "audio" && !next.url) return [];
      return [next];
    });
    if (files.length) message.files = files;
  }
  if (raw.usage && typeof raw.usage === "object") {
    const usage = raw.usage as ChatMessage["usage"];
    message.usage = {
      prompt_tokens: typeof usage?.prompt_tokens === "number" ? usage.prompt_tokens : undefined,
      completion_tokens: typeof usage?.completion_tokens === "number" ? usage.completion_tokens : undefined,
      total_tokens: typeof usage?.total_tokens === "number" ? usage.total_tokens : undefined,
      reasoning_tokens: typeof usage?.reasoning_tokens === "number" ? usage.reasoning_tokens : undefined,
    };
  }
  if (typeof raw.reasoning === "string" && raw.reasoning.trim()) {
    message.reasoning = raw.reasoning.trim().slice(0, 24_000);
  }
  if (Array.isArray(raw.steps)) {
    const steps = raw.steps.slice(0, 200).flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const step = item as { id?: unknown; tool?: unknown; label?: unknown; detail?: unknown; status?: unknown };
      const label = typeof step.label === "string" ? step.label.slice(0, 120) : "";
      if (!label || (step.status !== "running" && step.status !== "done" && step.status !== "error")) return [];
      const status = step.status as "running" | "done" | "error";
      const detail = typeof step.detail === "string" ? step.detail.slice(0, 120) : "";
      return [{ id: typeof step.id === "string" ? step.id.slice(0, 80) : label, tool: typeof step.tool === "string" ? step.tool.slice(0, 40) : "", label, status, ...(detail ? { detail } : {}) }];
    });
    if (steps.length) message.steps = steps;
  }
  return message;
}

export function asCloudChat(value: unknown): Chat {
  if (!value || typeof value !== "object") throw new Error("Не удалось сохранить диалог");
  const raw = value as Partial<Chat>;
  const id = asId(raw.id);
  const title = typeof raw.title === "string" && raw.title.trim() ? raw.title.trim().slice(0, 80) : "Новый диалог";
  const createdAt =
    typeof raw.createdAt === "number" && Number.isFinite(raw.createdAt) ? raw.createdAt : Date.now();
  const updatedAt =
    typeof raw.updatedAt === "number" && Number.isFinite(raw.updatedAt) ? raw.updatedAt : createdAt;
  const messages = Array.isArray(raw.messages)
    ? raw.messages.map(asMessage).filter((item): item is ChatMessage => item !== null)
    : [];
  const gone = asGone(raw.gone);
  return { id, title, createdAt, updatedAt, messages, unread: raw.unread === true, ...(gone.length ? { gone } : {}) };
}

function asGone(value: unknown): string[] {
  const list = typeof value === "string" ? (JSON.parse(value) as unknown) : value;
  return joinGone(Array.isArray(list) ? list.filter((item): item is string => typeof item === "string" && item.length > 0 && item.length <= 80) : []);
}

function parseMessages(value: unknown): ChatMessage[] {
  const source = typeof value === "string" ? (JSON.parse(value) as unknown) : value;
  if (!Array.isArray(source)) return [];
  return source.map(asMessage).filter((item): item is ChatMessage => item !== null);
}

async function readChats(userId: string): Promise<Chat[]> {
  const sql = await getSql();
  const rows = await sql<{
    id: string;
    title: string;
    messages: unknown;
    gone: unknown;
    unread: boolean | null;
    created_ms: number | string;
    updated_ms: number | string;
  }>`
    select id,
           title,
           messages,
           gone,
           unread,
           (extract(epoch from created_at) * 1000) as created_ms,
           (extract(epoch from updated_at) * 1000) as updated_ms
    from saved_chats
    where user_id = ${userId}
    order by updated_at desc
    limit ${MAX_CHATS}
  `;
  await (await chatSeal()).openChats(rows);
  return rows.map((row) => ({
    ...(asGone(row.gone).length ? { gone: asGone(row.gone) } : {}),
    id: row.id,
    title: row.title,
    createdAt: Math.round(Number(row.created_ms)),
    updatedAt: Math.round(Number(row.updated_ms)),
    messages: parseMessages(row.messages),
    unread: row.unread === true,
  }));
}

export const listCloudChats = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<Chat[]> => readChats(context.userId));

/**
 * Cheap change detector for the background poll: one md5 over id / updated_at / unread /
 * stored size of every chat, computed inside the database (pg_column_size does not even
 * detoast `messages`). The client downloads the chats again only when this changes.
 */
export const cloudChatsStamp = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<{ stamp: string }> => {
    const sql = await getSql();
    const rows = await sql<{ stamp: string | null }>`
      select md5(coalesce(string_agg(
               id || ':' || title || ':' || updated_at::text || ':' || coalesce(unread, false)::text || ':' || pg_column_size(messages)::text,
               ',' order by id), '')) as stamp
      from (
        select id, title, updated_at, unread, messages
        from saved_chats
        where user_id = ${context.userId}
        order by updated_at desc
        limit ${MAX_CHATS}
      ) c
    `;
    return { stamp: rows[0]?.stamp ?? "" };
  });

export const saveCloudChat = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(asCloudChat)
  .handler(({ context, data }) => persistCloudChat(context.userId, data));

/** Joins the copy of a device with the stored one. `gone`: the conversation was deleted on another device; `restore` is the person taking that back. */
export async function persistCloudChat(userId: string, data: Chat, how: { restore?: boolean } = {}): Promise<{ ok: true } | { ok: false; reason: "size" | "stale" | "gone" }> {
  const whole = JSON.stringify(data.messages);
  if (!fitsCloudChat(data.messages, whole)) return { ok: false, reason: "size" };
  const seal = await chatSeal(), kept = await seal.sealChat(userId, data.id, whole), title = await seal.sealTitle(userId, data.id, data.title);
  return withTransaction(async (sql) => {
    if (how.restore) await sql`delete from saved_chat_gone where user_id = ${userId} and id = ${data.id}`;
    else if ((await sql`select 1 from saved_chat_gone where user_id = ${userId} and id = ${data.id}`).length) return { ok: false, reason: "gone" };
    const inserted = await sql<{ id: string }>`
      insert into saved_chats (id, user_id, title, messages, gone, unread, created_at, updated_at)
      values (
        ${data.id}, ${userId}, ${title}, ${kept}::jsonb, ${JSON.stringify(joinGone(data.gone))}::jsonb, ${data.unread === true},
        to_timestamp(${data.createdAt} / 1000.0), to_timestamp(${data.updatedAt} / 1000.0)
      )
      on conflict (id) do nothing returning id
    `;
    if (!inserted[0]) {
      // Several devices and the streamed checkpoints of an answer write here at once.
      const [prev] = await sql<{ messages: unknown; gone: unknown; updated_ms: number | string }>`
        select messages, gone, (extract(epoch from updated_at) * 1000) as updated_ms
        from saved_chats where id = ${data.id} and user_id = ${userId} for update
      `;
      if (!prev) return { ok: false, reason: "stale" };
      const at = Math.round(Number(prev.updated_ms)), stale = at > data.updatedAt;
      const gone = joinGone(asGone(prev.gone), data.gone);
      const known = parseMessages(await seal.openMessages(data.id, prev.messages, sql));
      const joined = mergeMessages(known, data.messages, new Set(gone), stale);
      if (stale && !joined.added && joined.messages.length === known.length) return { ok: false, reason: "stale" };
      const messages = JSON.stringify(joined.messages);
      if (!fitsCloudChat(joined.messages, messages)) return { ok: false, reason: "size" };
      // When the result differs from what the device has, the time moves on: that device asks for the conversation again.
      const updated = stale || joined.extra || joined.kept ? Math.max(at, data.updatedAt) + 1 : data.updatedAt;
      await sql`
        update saved_chats
        set title = case when ${stale} then title else ${title} end, messages = ${await seal.sealChat(userId, data.id, messages, sql)}::jsonb, gone = ${JSON.stringify(gone)}::jsonb,
            unread = case when ${stale} then unread else ${data.unread === true} end, updated_at = to_timestamp(${updated} / 1000.0)
        where id = ${data.id} and user_id = ${userId}
      `;
    }
    await sql`
      delete from saved_chats
      where user_id = ${userId}
        and pinned_at is null
        and id not in (
          select id from saved_chats
          where user_id = ${userId}
          order by updated_at desc
          limit ${MAX_CHATS}
        )
    `;
    return { ok: true };
  });
}

/** Deletes conversations everywhere: other devices are told not to bring them back. Without an id: all of them. */
export async function dropCloudChats(userId: string, id?: string) {
  await withTransaction(async (sql) => {
    if (id) await sql`insert into saved_chat_gone (user_id, id) values (${userId}, ${id}) on conflict (user_id, id) do update set at = now()`;
    else await sql`insert into saved_chat_gone (user_id, id) select user_id, id from saved_chats where user_id = ${userId} on conflict (user_id, id) do update set at = now()`;
    if (id) {
      await sql`delete from saved_chats where id = ${id} and user_id = ${userId}`;
      await sql`delete from agent_tasks where chat_id = ${id} and user_id = ${userId}`;
    } else {
      await sql`delete from saved_chats where user_id = ${userId}`;
      await sql`delete from agent_tasks where user_id = ${userId}`;
    }
    await sql`delete from saved_chat_gone where user_id = ${userId} and at < now() - interval '400 days'`;
  });
}

export const goneCloudChats = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<string[]> => {
    const sql = await getSql();
    return (await sql<{ id: string }>`select id from saved_chat_gone where user_id = ${context.userId} order by at desc limit 1000`).map((row) => row.id);
  });

export const restoreCloudChat = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(asCloudChat)
  .handler(({ context, data }) => persistCloudChat(context.userId, data, { restore: true }));

export const deleteCloudChat = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(asId)
  .handler(async ({ context, data }): Promise<{ ok: true }> => {
    await dropCloudChats(context.userId, data);
    return { ok: true };
  });

export const deleteAllCloudChats = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(() => true)
  .handler(async ({ context }): Promise<{ ok: true }> => {
    await dropCloudChats(context.userId);
    return { ok: true };
  });

/** Adds a question typed outside the open page, with an empty reply that finishCloudReply will fill in. */
export async function startCloudReply(userId: string, chatId: string, text: string) {
  if (!/^[A-Za-z0-9-]{8,80}$/.test(chatId)) return { state: "missing" as const };
  const seal = await chatSeal();
  return withTransaction(async (sql) => {
    const [row] = await sql<{ messages: unknown }>`
      select messages from saved_chats where id = ${chatId} and user_id = ${userId} for update
    `;
    if (!row) return { state: "missing" as const };
    const messages = parseMessages(await seal.openMessages(chatId, row.messages, sql));
    const now = Date.now();
    const last = messages.at(-1);
    // A reply that is still being written; one that stopped long ago no longer counts.
    if (last?.live && now - last.createdAt < 5 * 60_000) return { state: "busy" as const };
    const model = [...messages].reverse().find((item) => item.role === "assistant" && item.model)?.model;
    if (!model) return { state: "missing" as const };
    const label = [...messages].reverse().find((item) => item.role === "assistant" && item.model === model)?.modelLabel;
    const question: ChatMessage = { id: crypto.randomUUID(), role: "user", content: text, createdAt: now };
    const reply: ChatMessage = { id: crypto.randomUUID(), role: "assistant", content: "", createdAt: now + 1, model, live: true, ...(label ? { modelLabel: label } : {}) };
    // An older answer that nobody finished does not go on waiting above the new question.
    const next = [...messages.map((item) => item.live && !item.taskId ? { ...item, live: undefined, ...(item.content.trim() ? { truncated: true } : { stopped: true }) } : item), question, reply];
    const serialized = JSON.stringify(next);
    if (!fitsCloudChat(next, serialized)) return { state: "full" as const };
    await sql`update saved_chats set messages = ${await seal.sealChat(userId, chatId, serialized, sql)}::jsonb, updated_at = greatest(updated_at, now()) where id = ${chatId} and user_id = ${userId}`;
    return {
      state: "ready" as const, model, messageId: reply.id,
      history: [...messages, question].filter((item) => item.content.trim() && !item.error).slice(-31).map(({ role, content }) => ({ role, content })),
    };
  });
}

export async function finishCloudReply(
  userId: string,
  chatId: string,
  messageId: string,
  patch: { taskId?: string; discardEmpty?: boolean; modelReaction?: ChatReaction; files?: ChatFile[]; sources?: Source[]; search?: SearchSummary; content: string; reasoning?: string; error?: string; imageUrl?: string; truncated?: boolean; live?: boolean; sync?: number; unread?: boolean; stopped?: boolean },
): Promise<void> {
  if (!/^[A-Za-z0-9-]{8,80}$/.test(chatId) || !/^[A-Za-z0-9-]{8,80}$/.test(messageId)) return;
  const seal = await chatSeal();
  await withTransaction(async (sql) => {
    const rows = await sql<{ messages: unknown }>`
      select messages from saved_chats where id = ${chatId} and user_id = ${userId} for update
    `;
    const row = rows[0];
    if (!row) return;
    const messages = parseMessages(await seal.openMessages(chatId, row.messages, sql));
    const index = messages.findIndex((item) => item.id === messageId);
    const current = messages[index];
    if (!current || current.role !== "assistant") return;
    if (typeof patch.sync === "number" && typeof current.sync === "number" && patch.sync < current.sync) return;
    const next: ChatMessage = { ...current, content: patch.content.slice(0, MAX_CLOUD_MESSAGE_CONTENT) };
    if (patch.sources) next.sources = patch.sources;
    if (patch.taskId) next.taskId = patch.taskId;
    if (patch.search) next.search = cleanSearchSummary(patch.search);
    if (typeof patch.sync === "number") next.sync = patch.sync;
    if (patch.live) next.live = true;
    else delete next.live;
    if (patch.reasoning?.trim()) next.reasoning = patch.reasoning.trim().slice(0, 24_000);
    else delete next.reasoning;
    if (patch.error?.trim()) next.error = patch.error.trim().slice(0, 500);
    else delete next.error;
    if (patch.truncated || patch.content.length > MAX_CLOUD_MESSAGE_CONTENT) next.truncated = true;
    else delete next.truncated;
    if (patch.stopped) next.stopped = true;
    else delete next.stopped;
    const imageUrl = keepImageUrl(patch.imageUrl);
    if (imageUrl) next.imageUrl = imageUrl;
    if (!next.live && !next.stopped && !next.error && !next.truncated && next.content.trim() && isChatReaction(patch.modelReaction))
      next.modelReaction = patch.modelReaction;
    else delete next.modelReaction;
    if (!next.live && !next.stopped && !next.error && !next.truncated && patch.files?.length) next.files = patch.files;
    else if (!next.live && (next.stopped || next.error || next.truncated || current.content.trim() !== next.content.trim()))
      delete next.files;
    if (patch.discardEmpty) {
      // A detached retry or a later settled response can have won the race;
      // never replace actual content/a terminal status with a discarded draft.
      if (current.content.trim() || current.imageUrl || current.error || current.stopped) return;
      messages.splice(index, 1);
    } else messages[index] = next;
    const serialized = JSON.stringify(messages);
    if (!fitsCloudChat(messages, serialized)) return;
    await sql`
      update saved_chats
      set messages = ${await seal.sealChat(userId, chatId, serialized, sql)}::jsonb,
          unread = ${patch.unread !== false},
          updated_at = greatest(updated_at, now())
      where id = ${chatId} and user_id = ${userId}
    `;
  });
}
