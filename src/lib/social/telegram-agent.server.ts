import { createHash } from "node:crypto";
import { getSql, withTransaction } from "@/lib/db";
import { answerTask, createTask, listTasks, readTask, rememberAsk, resumeTask, stopTask, waitingTask } from "@/lib/ai/tasks/run.server";
import type { TaskAnswer, TaskQuestion, TaskView } from "@/lib/ai/tasks/types";
import { TASK_PLACEHOLDER } from "@/lib/ai/tasks/types";
import { assertModelEntitlement } from "@/lib/social/access";
import { enforceDailyLimit } from "@/lib/social/limits";
import { diskImages, escapeHtml, splitMarkdown, telegramHtml } from "@/lib/social/telegram-format";
import { taskProgressHtml } from "@/lib/social/telegram-task-text";
import { sendDocument, sendPhoto, sendText, type Key } from "@/lib/social/telegram.server";

const SITE = "https://vvvion.space";
export const ASK_JOB = "Опишите задание ответом на это сообщение.";
export const ASK_DRAW = "Опишите картинку ответом на это сообщение.";
const short = (id: string) => id.replace(/-/g, "");
const long = (id: string) => `${id.slice(0, 8)}-${id.slice(8, 12)}-${id.slice(12, 16)}-${id.slice(16, 20)}-${id.slice(20)}`;
const mark = (question: TaskQuestion) => createHash("sha256").update(question.id).digest("hex").slice(0, 8);
const openButton = (chatId: string) => ({ text: "Открыть на сайте", url: `${SITE}/?chat=${encodeURIComponent(chatId)}` });

/** Where to write to this person now. An unlinked or banned account gets nothing, whatever the job remembers. */
async function recipient(userId: string): Promise<{ token: string; chat: string } | null> {
  const sql = await getSql();
  const [row] = await sql<{ token: string; chat_id: string }>`
    select b.token, l.chat_id from telegram_links l join telegram_bot b on b.id = 1 and b.token <> ''
    left join members m on m.user_id = l.user_id where l.user_id = ${userId} and m.banned_at is null`;
  return row && /^\d{1,20}$/.test(row.chat_id) ? { token: row.token, chat: row.chat_id } : null;
}

export async function appendToChat(userId: string, id: string, items: Record<string, unknown>[], unread = false) {
  await withTransaction(async (tx) => {
    const [current] = await tx<{ messages: unknown }>`select messages from saved_chats where id = ${id} and user_id = ${userId} for update`;
    if (!current) throw new Error("Диалог удалён. Нажмите /new");
    const seal = await import("@/lib/ai/chat-seal.server");
    const list = await seal.openMessages(id, current.messages, tx);
    await tx`update saved_chats set messages = ${await seal.sealChat(userId, id, JSON.stringify([...list, ...items].slice(-80)), tx)}::jsonb, updated_at = now(), unread = ${unread} where id = ${id} and user_id = ${userId}`;
  });
}

/** The dialogue both the site and the bot continue. */
export async function currentChat(userId: string, chatId: string | null, text: string): Promise<string> {
  const sql = await getSql();
  if (chatId) {
    const rows = await sql`select id from saved_chats where id = ${chatId} and user_id = ${userId}`;
    if (rows.length) return chatId;
  }
  const id = crypto.randomUUID();
  const title = await (await import("@/lib/ai/chat-seal.server")).sealTitle(userId, id, `Telegram · ${text.slice(0, 45)}`);
  await sql`insert into saved_chats (id, user_id, title, messages, created_at, updated_at) values (${id}, ${userId}, ${title}, '[]'::jsonb, now(), now())`;
  await sql`update telegram_sessions set chat_id = ${id} where user_id = ${userId}`;
  return id;
}

export async function startTelegramTask(token: string, chat: string, userId: string, session: { model: string; chat_id: string | null }, goal: string) {
  await assertModelEntitlement(session.model, userId);
  const limit = await enforceDailyLimit(userId);
  if (limit.blocked) throw new Error(limit.message);
  const sql = await getSql();
  const chatId = await currentChat(userId, session.chat_id, goal);
  const [row] = await sql<{ messages: unknown }>`select messages from saved_chats where id = ${chatId} and user_id = ${userId}`;
  const history = (row ? await (await import("@/lib/ai/chat-seal.server")).openMessages(chatId, row.messages) as { role?: unknown; content?: unknown }[] : [])
    .flatMap((item) => (item.role === "user" || item.role === "assistant") && typeof item.content === "string" ? [{ role: item.role, content: item.content }] : []).slice(-6);
  const [digest] = await sql<{ tz: string }>`select tz from telegram_digest_prefs where user_id = ${userId}`.catch(() => []);
  const now = Date.now();
  const message = await sendText(token, chat, taskProgressHtml({ title: goal, status: "queued", plan: [], steps: [], createdAt: now, finishedAt: null, canResume: false, error: "" }), { html: true });
  const answerId = `telegram-${crypto.randomUUID()}`;
  const task = await createTask({
    userId, chatId, messageId: answerId, model: session.model, lang: "ru", goal, history, privateInput: false,
    options: { autonomy: "auto", web: true, image: true, files: true, engine: "duck", imageModel: "", timeZone: digest?.tz || "Asia/Almaty", memory: "", style: "", telegram: { chat, message } },
  });
  if ("error" in task) {
    await sendText(token, chat, "Уже идут три задания. Дождитесь одного из них или остановите лишнее в /tasks.", { edit: message });
    return;
  }
  await appendToChat(userId, chatId, [
    { id: `telegram-${crypto.randomUUID()}`, role: "user", content: goal, createdAt: now, job: true },
    { id: answerId, role: "assistant", content: TASK_PLACEHOLDER.ru, createdAt: now + 1, model: session.model, taskId: task.id },
  ]);
}

const liveKeys = (task: TaskView): Key => [[{ text: "Остановить", data: `ts:${short(task.id)}` }, openButton(task.chatId)]];

// Edits of one message go in order, and nothing may overwrite the final state.
const lines = new Map<string, Promise<unknown>>();
const settled = new Set<string>();
function inLine<T>(id: string, work: () => Promise<T>): Promise<T | undefined> {
  const next = (lines.get(id) ?? Promise.resolve()).catch(() => undefined).then(work).catch(() => undefined);
  lines.set(id, next);
  void next.finally(() => { if (lines.get(id) === next) lines.delete(id); });
  return next;
}

export async function showTaskProgress(userId: string, task: TaskView, bot: { chat: string; message: number }) {
  if (!bot.message || settled.has(task.id)) return;
  await inLine(task.id, async () => {
    if (settled.has(task.id)) return;
    const to = await recipient(userId);
    if (to?.chat === bot.chat) await sendText(to.token, bot.chat, taskProgressHtml(task), { html: true, edit: bot.message, keyboard: liveKeys(task) });
  });
}

/** Stopping works from the site and from the bot; the progress message says so either way. */
export async function showTaskStopped(userId: string, task: TaskView, bot: { chat: string; message: number }) {
  settled.add(task.id);
  setTimeout(() => settled.delete(task.id), 60_000).unref?.();
  const to = await recipient(userId);
  if (to?.chat !== bot.chat || !bot.message) return;
  await inLine(task.id, () => sendText(to.token, bot.chat, taskProgressHtml(task), { html: true, edit: bot.message, keyboard: [[...(task.canResume ? [{ text: "Продолжить", data: `tr:${short(task.id)}` }] : []), openButton(task.chatId)]] }));
}

function questionOf(task: TaskView): { text: string; keyboard: Key } | null {
  const question = task.question;
  if (!question) return null;
  const data = (value: string | number) => `tq:${short(task.id)}:${mark(question)}:${value}`;
  const head = `<b>${escapeHtml(task.title.slice(0, 120))}</b>\n\n`;
  if (question.kind === "image_model") return {
    text: `${head}Какой моделью нарисовать?\n<i>${escapeHtml(question.prompt.slice(0, 300))}</i>`,
    keyboard: [...question.options.map((item, index) => [{ text: item.label, data: data(index) }]), [{ text: "Не рисовать", data: data("n") }]],
  };
  if (question.kind === "approve") {
    const ask = /^(?:calendar_|memory_|message_friend|search_vvvion)/.test(question.tool) ? "Разрешить это действие?" : question.tool === "mcp" ? "Отправить это в подключённый сервис?" : question.tool === "generate_image" ? "Нарисовать картинку?" : "Записать на Диск?";
    return { text: `${head}${ask}\n${question.lines.map((line) => escapeHtml(line.replace(/(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?/g, "$3.$2.$1 $4"))).join("\n")}`, keyboard: [[{ text: "Разрешить", data: data("y") }, { text: "Не надо", data: data("n") }]] };
  }
  return { text: `${head}${escapeHtml(question.title)}\n\n<i>${question.options.length ? "Выберите вариант или ответьте" : "Ответьте"} на это сообщение своими словами.</i>`, keyboard: question.options.map((option, index) => [{ text: option, data: data(index) }]) };
}

/** Sends a finished result with its pictures and files. */
async function sendResult(token: string, chat: string, userId: string, task: TaskView) {
  const parts = splitMarkdown(task.result);
  const keys: Key = [
    ...task.next.map((item, index) => [{ text: item.length > 60 ? `${item.slice(0, 59)}…` : item, data: `tn:${short(task.id)}:${index}` }]),
    [...(task.canResume ? [{ text: "Продолжить", data: `tr:${short(task.id)}` }] : []), openButton(task.chatId)],
  ];
  for (const id of diskImages(task.result)) await sendDiskImage(token, chat, userId, id);
  for (let index = 0; index < parts.length; index += 1) {
    const html = telegramHtml(parts[index]!);
    if (html) await sendText(token, chat, html, { html: true, keyboard: index === parts.length - 1 ? keys : undefined });
  }
  await sendDocuments(token, chat, userId, task);
}

/** PDF, Word and PowerPoint files of a job. Sites and notes stay links: they are meant to be opened on the site. */
async function sendDocuments(token: string, chat: string, userId: string, task: TaskView) {
  const ids = task.files.filter((file) => file.url?.startsWith("/api/disk/") && /\.(?:pdf|docx|pptx|xlsx)$/i.test(file.name)).map((file) => file.id).slice(-12);
  const sql = ids.length ? await getSql() : null;
  for (const id of ids) {
    const [file] = await sql!<{ data: string; mime: string; name: string }>`select data, mime, name from disk_files where id = ${id} and user_id = ${userId} and bytes <= 20000000`;
    if (file?.data) await sendDocument(token, chat, Buffer.from(file.data, "base64"), file.mime, file.name);
  }
}

export async function sendDiskImage(token: string, chat: string, userId: string, id: string) {
  const sql = await getSql();
  const [file] = await sql<{ data: string; mime: string; name: string }>`select data, mime, name from disk_files where id = ${id} and user_id = ${userId} and kind = 'image' and bytes <= 9500000`;
  if (file?.data) await sendPhoto(token, chat, Buffer.from(file.data, "base64"), file.mime, file.name);
}

export async function tellTask(userId: string, task: TaskView, origin?: { chat: string; message: number }) {
  if (task.status !== "waiting") settled.add(task.id);
  const to = await recipient(userId);
  if (!to) return;
  const here = origin?.chat === to.chat && origin.message ? origin.message : 0;
  if (here) await inLine(task.id, () => sendText(to.token, to.chat, taskProgressHtml(task), { html: true, edit: here, keyboard: task.status === "waiting" ? liveKeys(task) : [[openButton(task.chatId)]] }));
  if (task.status === "waiting") {
    const form = questionOf(task);
    if (!form) return;
    const message = await sendText(to.token, to.chat, form.text, { html: true, keyboard: form.keyboard });
    if (message && task.question?.kind === "ask") await rememberAsk(userId, task.id, message);
  } else if (task.status === "done") {
    if (here) await sendResult(to.token, to.chat, userId, task);
    else await sendText(to.token, to.chat, `✅ <b>Задание готово</b>\n${escapeHtml(task.title)}`, { html: true, keyboard: [[{ text: "Прислать сюда", data: `tg:${short(task.id)}` }, openButton(task.chatId)]] });
  } else if (task.status === "failed") {
    const keys: Key = [[...(task.canResume ? [{ text: "Продолжить", data: `tr:${short(task.id)}` }] : []), openButton(task.chatId)]];
    await sendText(to.token, to.chat, here ? "Задание остановилось. Его можно продолжить с того же места." : taskProgressHtml(task), { html: !here, keyboard: keys });
  }
  // The set only has to outlive edits that are already on their way.
  setTimeout(() => settled.delete(task.id), 60_000).unref?.();
}

/** Buttons under job messages. Returns the short answer for the pressed button. */
export async function taskButton(token: string, chat: string, userId: string, data: string, message: number, follow: (chatId: string, text: string) => Promise<void>): Promise<string> {
  const match = /^t([qsrngw]):([a-f0-9]{32})(?::([a-f0-9]{8}))?(?::?(y|n|\d{1,2}))?$/.exec(data);
  if (!match) return "Кнопка устарела";
  const id = long(match[2]!);
  const task = await readTask(userId, id);
  if (!task || task === "same") return "Задание не найдено";
  if (match[1] === "s") {
    if (!(await stopTask(userId, id))) return "Задание уже закончилось";
    return "Остановлено";
  }
  if (match[1] === "r") {
    const result = await resumeTask(userId, id);
    if ("error" in result) return result.error === "missing" ? "Продолжить нельзя" : result.error;
    settled.delete(id);
    return "Продолжаю";
  }
  if (match[1] === "g") { await sendResult(token, chat, userId, task); return ""; }
  if (match[1] === "w") { await tellTask(userId, task); return ""; }
  if (match[1] === "n") {
    const text = task.next[Number(match[4])];
    if (!text) return "Кнопка устарела";
    await follow(task.chatId, text);
    return "";
  }
  const question = task.question;
  // An old button must never answer a newer question.
  if (!question || mark(question) !== match[3]) return "На этот вопрос уже ответили";
  const value = match[4] ?? "";
  const index = Number(value);
  let answer: TaskAnswer = { questionId: question.id, choice: value === "y" ? "yes" : value === "n" ? "no" : "" };
  let label = value === "y" ? "Разрешено" : question.kind === "image_model" ? "Без картинки" : "Отклонено";
  if (value !== "y" && value !== "n") {
    const picked = question.kind === "image_model" ? question.options[index] : question.kind === "ask" ? { id: question.options[index] ?? "", label: question.options[index] ?? "" } : undefined;
    if (!picked?.id) return "Кнопка устарела";
    answer = { questionId: question.id, choice: picked.id };
    label = picked.label;
  }
  if (!(await answerTask(userId, id, answer))) return "На этот вопрос уже ответили";
  if (message) await sendText(token, chat, `<b>${escapeHtml(task.title.slice(0, 120))}</b>\n${escapeHtml(label)}`, { html: true, edit: message }).catch(() => 0);
  return label.slice(0, 100);
}

/** A reply in the person's own words to a question of a job. */
export async function answerByReply(userId: string, message: number, text: string): Promise<boolean> {
  const task = await waitingTask(userId, message);
  return task?.question?.kind === "ask" ? answerTask(userId, task.id, { questionId: task.question.id, text }) : false;
}

export async function sendTaskList(token: string, chat: string, userId: string) {
  const tasks = (await listTasks(userId)).slice(0, 8);
  const word = { queued: "В очереди", running: "Работает", waiting: "Ждёт ответа", done: "Готово", failed: "Не закончено", stopped: "Остановлено" } as const;
  if (!tasks.length) {
    await sendText(token, chat, "Заданий пока нет. Отправьте /agent и опишите, что сделать: сравнить, изучить, собрать отчёт или сайт.", { keyboard: [[{ text: "Дать задание", data: "go:agent" }], [{ text: "‹ Меню", data: "go:menu" }]] });
    return;
  }
  const keyboard: Key = tasks.flatMap((task, index) => task.status === "waiting" ? [[{ text: `${index + 1}. Ответить`, data: `tw:${short(task.id)}` }, { text: "Остановить", data: `ts:${short(task.id)}` }]]
    : task.status === "running" || task.status === "queued" ? [[{ text: `${index + 1}. Остановить`, data: `ts:${short(task.id)}` }]]
    : task.status === "done" ? [[{ text: `${index + 1}. Прислать результат`, data: `tg:${short(task.id)}` }]] : []);
  keyboard.push([{ text: "Новое задание", data: "go:agent" }, { text: "‹ Меню", data: "go:menu" }]);
  await sendText(token, chat, `<b>Задания агента</b>\n\n${tasks.map((task, index) => `${index + 1}. ${escapeHtml(task.title.slice(0, 90))}\n<i>${word[task.status]}${task.total ? ` · ${task.done}/${task.total}` : ""}</i>`).join("\n\n")}`, { html: true, keyboard });
}
