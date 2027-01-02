import { openChats, openMessages, openTitle, sealTitle } from "@/lib/ai/chat-seal.server";
import { asCloudChat, dropCloudChats, finishCloudReply, persistCloudChat } from "@/lib/ai/cloud";
import { documentText } from "@/lib/files/document-text";
import { getSql } from "@/lib/db";
import type { Chat, ChatFile, ChatMessage, ChatPart } from "@/lib/ai/types";
import { availableReasoning } from "@/lib/ai/reasoning";
import { TASK_ID } from "@/lib/ai/tasks/types";
import { chatReactions, isChatReaction, peelModelReaction } from "@/lib/ai/question-like";
import { showChatTitle } from "@/lib/ai/defaults";
import { MAIN_ORIGIN } from "@/lib/site-hosts";
import { mobileError } from "./http.server";

const CHAT_ID = /^[A-Za-z0-9-]{8,80}$/;
const FILE_TEXT = 12_000;
/** While an answer is written its chat is saved every few seconds. Silence this long means that nobody writes it any more. */
const QUIET = 5 * 60_000;
const NO_ANSWER = "Ответ прервался и не дошёл. Спросите ещё раз.";
/** An answer that was left "being written" is over: with what it has, or with a plain reason. A job of the agent lives on its own. */
export function closeLive(messages: readonly ChatMessage[], only: (item: ChatMessage) => boolean = () => true): ChatMessage[] {
  return messages.map((item) => {
    if (!item.live || item.taskId || !only(item)) return item;
    const { live: _live, ...rest } = item;
    return item.content.trim() || item.imageUrl ? { ...rest, truncated: true } : { ...rest, error: item.error || NO_ANSWER };
  });
}
const idOf = (value: unknown) => typeof value === "string" && CHAT_ID.test(value) ? value : mobileError(404, "Диалог не найден");

/** The list of conversations without their texts: a phone opens one at a time. */
export async function aiChats(userId: string, query = new URLSearchParams()) {
  const sql = await getSql();
  // An open list asks every few seconds: the same state costs one short answer.
  const [mark] = await sql<{ stamp: string }>`select md5(coalesce(string_agg(id || title || updated_at::text || coalesce(unread, false)::text || coalesce(pinned_at::text, ''), ',' order by id), '') || coalesce(max(date_trunc('minute', now()))::text, '')) as stamp from saved_chats where user_id = ${userId}`;
  const stamp = mark?.stamp ?? "";
  if (stamp && query.get("stamp") === stamp) return { same: true, stamp };
  const rows = await sql<{ id: string; title: string; pinned: boolean; unread: boolean | null; at: string; messages: unknown; near: boolean }>`
    select id, title, pinned_at is not null as pinned, unread, (extract(epoch from updated_at) * 1000)::bigint::text as at, messages, updated_at > now() - interval '5 minutes' as near
    from saved_chats where user_id = ${userId} order by (pinned_at is not null) desc, updated_at desc limit 80`;
  await openChats(rows);
  const last = (row: { messages: unknown }) => (row.messages as { content?: unknown; live?: unknown }[]).at(-1);
  return { stamp, chats: rows.map((row) => ({ id: row.id, title: row.title, preview: String(last(row)?.content ?? "").slice(0, 600).replace(/\s+/g, " ").slice(0, 140), at: Number(row.at), unread: row.unread === true, pinned: row.pinned, live: row.near && last(row)?.live === true })) };
}

async function readChat(userId: string, id: string): Promise<Chat | null> {
  const sql = await getSql();
  const [row] = await sql<{ title: string; messages: unknown; created: number | string; updated: number | string }>`
    select title, messages, extract(epoch from created_at) * 1000 as created, extract(epoch from updated_at) * 1000 as updated
    from saved_chats where id = ${id} and user_id = ${userId}
  `;
  return row ? asCloudChat({ id, title: await openTitle(id, row.title), createdAt: Math.round(Number(row.created)), updatedAt: Math.round(Number(row.updated)),
    messages: await openMessages(id, row.messages) as never }) : null;
}

/** One conversation. Heavy inline pictures stay out: a phone asks for them by address. */
export async function aiChat(userId: string, query: URLSearchParams) {
  const chat = await readChat(userId, idOf(query.get("id")));
  if (!chat) return mobileError(404, "Диалог не найден");
  const sql = await getSql();
  await sql`update saved_chats set unread = false where id = ${chat.id} and user_id = ${userId} and unread`;
  const last = chat.messages.at(-1)?.id;
  chat.messages = closeLive(chat.messages, (item) => item.id !== last || Date.now() - chat.updatedAt > QUIET);
  // Answers saved before may hold the mark of a reaction among their words.
  const peeled = new Map(chat.messages.flatMap((item) => item.role === "assistant" && item.content.includes("[[") ? [[item.id, peelModelReaction(item.content, true)] as const] : []));
  const modelReactions = new Map(chat.messages.flatMap((item, at) => {
    const reaction = item.role === "assistant" ? item.modelReaction ?? peeled.get(item.id)?.reaction : undefined, before = chat.messages[at - 1];
    const question = item.replyToUserId ?? (before?.role === "user" ? before.id : undefined);
    return reaction && question ? [[question, reaction] as const] : [];
  }));
  return {
    id: chat.id, title: chat.title, at: chat.updatedAt,
    messages: chat.messages.slice(-200).map((item) => ({
      id: item.id, role: item.role, text: peeled.get(item.id)?.text ?? item.content, at: item.createdAt,
      ...(item.model ? { model: item.model, modelLabel: item.modelLabel ?? item.model } : {}),
      ...(item.error ? { error: item.error } : {}), ...(item.live ? { live: true } : {}), ...(item.stopped ? { stopped: true } : {}),
      ...(item.imageUrl && !item.imageUrl.startsWith("data:") ? { imageUrl: item.imageUrl } : {}),
      ...(item.sources?.length ? { sources: item.sources.slice(0, 12).map(({ title, url, snippet, publishedAt }) => ({ title, url, snippet: (snippet ?? "").slice(0, 300), ...(publishedAt ? { publishedAt } : {}) })) } : {}),
      ...(item.search ? { search: item.search } : {}), ...(item.truncated ? { truncated: true } : {}), ...(item.web ? { web: true } : {}), ...(item.image ? { image: true } : {}),
      ...(item.usage ? { usage: { in: item.usage.prompt_tokens ?? 0, out: item.usage.completion_tokens ?? 0, think: item.usage.reasoning_tokens ?? 0 } } : {}),
      ...(item.reactions?.length ? { reactions: item.reactions } : {}), ...(modelReactions.has(item.id) ? { modelReaction: modelReactions.get(item.id) } : {}),
      ...(item.steps?.length ? { steps: item.steps } : {}), ...(item.reasoning ? { reasoning: item.reasoning.slice(0, 12_000) } : {}), ...(item.taskId ? { taskId: item.taskId } : {}),
      ...(item.files?.length ? { files: item.files.map(({ id, name, mime, kind, size, url, dataUrl }) => ({ id, name, mime, kind, size, url, ...(dataUrl && dataUrl.length < 60_000 ? { thumb: dataUrl } : {}) })) } : {}),
    })),
  };
}

/** What the settings of the chat offer: the same choices as on the site. */
export async function aiOptions(userId: string, query = new URLSearchParams()) {
  const { readChatUsage } = await import("@/lib/social/limits");
  if (query.get("only") === "usage") return { usage: await readChatUsage(userId) };
  const [{ readPublicModels, readImageModels }, { personaShopOf }] = await Promise.all([import("@/lib/social/admin"), import("@/lib/social/personas")]);
  const [models, images, shop, usage] = await Promise.all([readPublicModels(), readImageModels(), personaShopOf(userId), readChatUsage(userId).catch(() => null)]);
  const small = (icon: string | undefined) => (icon && icon.length < 40_000 ? icon : "");
  return {
    models: models.map((row) => ({ id: row.name, name: row.displayName, premium: row.premiumOnly === true, icon: small(row.icon), reasoning: row.reasoning ? availableReasoning(row.reasoning) : [] })),
    images: images.map((row) => ({ id: row.name, name: row.displayName, icon: small(row.icon) })),
    personas: shop.items.map((row) => ({ id: row.id, name: row.name, role: row.role, face: row.face, open: row.owned || row.viaPremium, price: row.price })),
    persona: shop.activeId,
    usage,
  };
}

/** One job of the agent: its plan, steps, question and files. */
export async function aiTask(userId: string, query: URLSearchParams) {
  const id = query.get("id") ?? "";
  if (query.get("list") === "1") return { tasks: await (await import("@/lib/ai/tasks/run.server")).listTasks(userId) };
  if (!TASK_ID.test(id)) return mobileError(404, "Задание не найдено");
  const { readTask } = await import("@/lib/ai/tasks/run.server");
  const rev = Number(query.get("rev"));
  const task = await readTask(userId, id, query.has("rev") && Number.isInteger(rev) ? rev : undefined);
  if (!task) return mobileError(404, "Задание не найдено");
  return task === "same" ? { same: true } : { task };
}

export async function aiAct(userId: string, body: Record<string, unknown>) {
  const sql = await getSql();
  if (body.action === "clear") {
    await dropCloudChats(userId);
    return { ok: true };
  }
  if (body.action === "persona") {
    const { choosePersona } = await import("@/lib/social/personas");
    const shop = await choosePersona(userId, typeof body.id === "string" ? body.id : "").catch((error: unknown) => mobileError(400, error instanceof Error ? error.message : "Роль не выбрана"));
    return { active: shop.activeId };
  }
  if (typeof body.action === "string" && body.action.startsWith("task-")) {
    const tasks = await import("@/lib/ai/tasks/run.server");
    const task = typeof body.id === "string" && TASK_ID.test(body.id) ? body.id : mobileError(404, "Задание не найдено");
    if (body.action === "task-stop") return { ok: await tasks.stopTask(userId, task) };
    if (body.action === "task-resume") { const result = await tasks.resumeTask(userId, task); return "ok" in result ? result : mobileError(400, result.error); }
    if (body.action === "task-answer") {
      const word = (value: unknown, size: number) => (typeof value === "string" ? value.slice(0, size) : undefined);
      return { ok: await tasks.answerTask(userId, task, { questionId: word(body.questionId, 80) ?? "", choice: word(body.choice, 200), text: word(body.text, 2_000) }) };
    }
    return mobileError(400, "Действие не найдено");
  }
  const id = idOf(body.chatId);
  // A copy for everyone with the link: the whole conversation, or one answer with its question.
  if (body.action === "share") {
    const chat = await readChat(userId, id);
    if (!chat) return mobileError(404, "Диалог не найден");
    const at = typeof body.messageId === "string" ? chat.messages.findIndex((item) => item.id === body.messageId) : -1;
    if (body.messageId && at < 0) return mobileError(404, "Сообщение не найдено");
    if (chat.messages.at(-1)?.live && Date.now() - chat.updatedAt < QUIET && at < 0) return mobileError(409, "Дождитесь конца ответа");
    const { asPublicChat } = await import("@/lib/ai/share-core");
    const { publishCopy } = await import("@/lib/ai/share-copy.server");
    const picked = at < 0 ? closeLive(chat.messages) : chat.messages.slice(chat.messages[at - 1]?.role === "user" ? at - 1 : at, at + 1);
    try {
      const { id: token } = await publishCopy(userId, asPublicChat({ title: showChatTitle(chat.title), messages: picked }));
      return { url: `${MAIN_ORIGIN}/s/${token}` };
    } catch (error) { return mobileError(400, error instanceof Error && /^[А-ЯЁ]/.test(error.message) ? error.message : "Ссылка не создалась. Попробуйте ещё раз"); }
  }
  if (body.action === "delete") {
    await dropCloudChats(userId, id);
    return { ok: true };
  }
  if (body.action === "pin" || body.action === "unread") {
    const on = body.on === true;
    const changed = body.action === "pin"
      ? await sql`update saved_chats set pinned_at = ${on ? new Date().toISOString() : null}::timestamptz, updated_at = updated_at + interval '1 millisecond' where id = ${id} and user_id = ${userId} returning id`
      : await sql`update saved_chats set unread = ${on}, updated_at = updated_at + interval '1 millisecond' where id = ${id} and user_id = ${userId} returning id`;
    return changed.length ? { ok: true } : mobileError(404, "Диалог не найден");
  }
  if (body.action === "react" || body.action === "delete-message" || body.action === "trim") {
    const chat = await readChat(userId, id);
    const at = chat?.messages.findIndex((item) => item.id === body.messageId) ?? -1;
    if (!chat || at < 0) return mobileError(404, "Сообщение не найдено");
    const found = chat.messages[at]!;
    const before = chat.messages.map((item) => item.id);
    if (chat.messages.at(-1)?.live && Date.now() - chat.updatedAt < QUIET) return mobileError(409, "Дождитесь конца ответа");
    if (body.action === "delete-message") chat.messages.splice(at, 1);
    // The question is asked in another way: it and everything after it give place to the new one.
    else if (body.action === "trim") chat.messages.splice(at);
    else {
      if (!isChatReaction(body.reaction)) return mobileError(400, "Реакция не найдена");
      const kind = body.reaction;
      found.reactions = chatReactions(body.on === false ? (found.reactions ?? []).filter((item) => item !== kind) : [...(found.reactions ?? []), kind]);
    }
    const kept = await persistCloudChat(userId, { ...chat, updatedAt: chat.updatedAt + 1, gone: before.filter((item) => !chat.messages.some((row) => row.id === item)) });
    return kept.ok ? { ok: true, reactions: body.action === "react" ? found.reactions ?? [] : [] } : mobileError(409, "Диалог изменился на другом устройстве. Откройте его ещё раз");
  }
  if (body.action === "rename") {
    const title = typeof body.title === "string" ? body.title.trim().slice(0, 80) : "";
    if (!title) mobileError(400, "Введите название");
    const changed = await sql`update saved_chats set title = ${await sealTitle(userId, id, title)}, updated_at = updated_at + interval '1 millisecond' where id = ${id} and user_id = ${userId} returning id`;
    return changed.length ? { ok: true } : mobileError(404, "Диалог не найден");
  }
  return mobileError(400, "Действие не найдено");
}

type Input = { model: string; messages: { role: "user" | "assistant"; content: string }[]; chatId?: string; images?: string[]; files?: string[]; save?: true; format?: "image" | "scenario" | "job"; webSearch?: true; ask?: true };

async function attached(userId: string, ids: string[]): Promise<{ files: ChatFile[]; notes: string[] }> {
  const files: ChatFile[] = [];
  const notes: string[] = [];
  const sql = await getSql();
  for (const id of ids) {
    const [meta] = await sql<{ name: string; mime: string; size: number }>`
      select name, mime, size from file_uploads where id = ${id} and user_id = ${userId} and room_id = 'chat' and received = size
    `;
    if (!meta) throw new Error("Файл не найден. Приложите его ещё раз");
    const url = `/api/circle-file/${id}`;
    if (Number(meta.size) > 12_000_000) {
      files.push({ id, name: meta.name, mime: meta.mime, kind: "file", size: Number(meta.size), url });
      notes.push(`Приложен файл «${meta.name}», он больше 12 МБ и не прочитан.`);
      continue;
    }
    const parts = await sql<{ idx: number; data: string }>`select idx, data from file_chunks where id = ${id} order by idx`;
    const { openPiece } = await import("@/lib/seal/seal.server");
    const bytes = Buffer.concat(await Promise.all(parts.map((part) => openPiece(id, Number(part.idx), part.data))));
    const plain = !bytes.subarray(0, 4_000).includes(0) && !/^(?:application\/pdf|image|audio|video)/.test(meta.mime);
    const read = plain ? { text: bytes.toString("utf8") } : documentText(meta.name, bytes, meta.mime);
    const text = read.text.trim();
    files.push({ id, name: meta.name, mime: meta.mime, kind: text ? "text" : "file", size: Number(meta.size), url, ...(text ? { text: text.slice(0, 8_000) } : {}) });
    notes.push(text ? `Файл «${meta.name}»:\n${text.slice(0, FILE_TEXT)}` : `Приложен файл «${meta.name}». ${"problem" in read && read.problem ? read.problem : "Его текст не прочитан."}`);
  }
  return { files, notes };
}

/** Prepares a question from the phone: reads its files, adds its pictures and, when asked, stores both sides in the account. */
export async function openTurn(userId: string, input: Input, messageId: string): Promise<{ saved: boolean; messages: { role: string; content: string | ChatPart[] }[] }> {
  const question = input.messages.at(-1)!;
  const { files, notes } = await attached(userId, input.files ?? []);
  const words = [question.content, ...notes].join("\n\n").slice(0, 24_000);
  const content: string | ChatPart[] = input.images?.length
    ? [{ type: "text", text: words }, ...input.images.map((url) => ({ type: "image_url" as const, image_url: { url } }))]
    : words;
  const messages = [...input.messages.slice(0, -1), { role: "user", content }];
  if (!input.save || !input.chatId) return { saved: false, messages };
  const now = Date.now();
  const stored = await readChat(userId, input.chatId);
  const sql = await getSql();
  if (!stored && (await sql`select 1 from saved_chats where id = ${input.chatId}`).length) throw new Error("Диалог не найден");
  const [label] = await sql<{ label: string }>`select coalesce(nullif(display_name, ''), name) as label from catalog_models where name = ${input.model}`;
  const pictures: ChatFile[] = (input.images ?? []).map((dataUrl, index) => ({ id: `${messageId}-i${index}`, name: `photo-${index + 1}.jpg`, mime: "image/jpeg", kind: "image", ...(dataUrl.length < 180_000 ? { dataUrl } : {}) }));
  const asked: ChatMessage = { id: crypto.randomUUID(), role: "user", content: question.content, createdAt: now,
    ...(input.format === "image" ? { image: true } : {}), ...(input.format === "scenario" ? { scenario: true } : {}), ...(input.format === "job" ? { job: true } : {}), ...(input.webSearch ? { web: true } : {}), ...(input.ask ? { ask: true } : {}),
    ...(files.length + pictures.length ? { files: [...pictures, ...files] } : {}) };
  const reply: ChatMessage = { id: messageId, role: "assistant", content: "", createdAt: now + 1, model: input.model, live: true, ...(input.format === "image" ? { image: true } : {}), ...(label ? { modelLabel: label.label } : {}) };
  // Asking again replaces the last answer instead of repeating the question.
  const before = closeLive(stored?.messages ?? []);
  const again = before.at(-1)?.role === "assistant" && before.at(-2)?.role === "user" && before.at(-2)!.content === question.content &&
    input.messages.length > 0 && !(input.files?.length || input.images?.length) && Boolean(before.at(-1)!.error || before.at(-1)!.stopped);
  const chat: Chat = {
    id: input.chatId, title: stored?.title ?? (question.content.replace(/\s+/g, " ").trim().slice(0, 60) || "Новый диалог"),
    createdAt: stored?.createdAt ?? now, updatedAt: Math.max(now, (stored?.updatedAt ?? 0) + 1),
    messages: [...(again ? before.slice(0, -2) : before), asked, reply],
    ...(again ? { gone: before.slice(-2).map((item) => item.id) } : {}),
  };
  // Writing into a conversation that was deleted elsewhere begins it anew.
  const kept = await persistCloudChat(userId, asCloudChat(chat), { restore: !stored });
  return { saved: kept.ok, messages };
}

/** Closes an answer that nobody will finish. What has been written of it stays. */
export async function failTurn(userId: string, chatId: string, messageId: string, error: string) {
  const item = (await readChat(userId, chatId).catch(() => null))?.messages.find((row) => row.id === messageId);
  if (!item || !item.live) return;
  await finishCloudReply(userId, chatId, messageId, { content: item.content, reasoning: item.reasoning, imageUrl: item.imageUrl,
    ...(item.content.trim() ? { truncated: true } : { error }), sync: 2_000_000_000 }).catch(() => undefined);
}
