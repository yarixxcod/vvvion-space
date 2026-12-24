import { handleChat } from "@/lib/ai/proxy.server";
import { finishCloudReply, startCloudReply } from "@/lib/ai/cloud";
import { getSql } from "@/lib/db";
import { mobileError } from "./http.server";
import { replyTarget } from "./reply-target";

const MAX_TEXT = 4000;

/** An answer typed in a notification: to a person at once, to a model with the reply coming back as the next notification. */
export async function replyFromNotice(userId: string, input: Record<string, unknown>, request: Request) {
  const target = replyTarget(input.url);
  const text = typeof input.text === "string" ? input.text.trim() : "";
  if (!target) mobileError(400, "Непонятно, куда отвечать");
  if (!text || text.length > MAX_TEXT) mobileError(400, "Напишите сообщение до 4000 символов");
  if (target.kind === "room") {
    const { deliverRoomMessage } = await import("@/lib/social/messenger");
    try {
      const sent = await deliverRoomMessage(userId, { roomId: target.id, body: text, files: [], replyToId: null });
      const sql = await getSql();
      await sql`update room_members set last_read_at = greatest(last_read_at, now()) where room_id = ${target.id} and user_id = ${userId}`.catch(() => undefined);
      return { ok: true, id: sent.id };
    } catch (error) {
      mobileError(422, error instanceof Error && /[а-я]/i.test(error.message) ? error.message.slice(0, 160) : "Сообщение не отправлено");
    }
  }
  const started = await startCloudReply(userId, target.id, text);
  if (started.state === "busy") mobileError(422, "Модель ещё отвечает на прошлый вопрос");
  if (started.state !== "ready") mobileError(422, "Продолжите этот чат в приложении");
  void answer(userId, target.id, started, request);
  return { ok: true, id: started.messageId };
}

type Started = Extract<Awaited<ReturnType<typeof startCloudReply>>, { state: "ready" }>;

async function answer(userId: string, chatId: string, started: Started, request: Request) {
  const { model, messageId, history } = started;
  const headers = new Headers({ "content-type": "application/json" });
  for (const name of ["x-forwarded-for", "x-real-ip", "x-vvvion-lang", "user-agent"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const fail = async (message: string) => {
    await finishCloudReply(userId, chatId, messageId, { content: "", error: message, sync: 2_000_000_000, unread: true });
    const { pushAiFail } = await import("@/lib/social/push.server");
    await pushAiFail(userId, chatId, messageId, true);
  };
  try {
    const body = JSON.stringify({
      kind: "builtin", mode: "chat", model, messages: history, track: { chatId, messageId },
      agent: { autonomy: "auto", web: true, image: false, files: false },
    });
    const response = await handleChat(new Request(request.url, { method: "POST", headers, body }), { mobileActorId: userId });
    if (!response.ok || !response.body) {
      const denied = await response.json().catch(() => null) as { message?: unknown } | null;
      await fail(typeof denied?.message === "string" ? denied.message : "Модель не ответила");
      return;
    }
    // The chat code saves the reply and sends the notification once the stream is read to its end.
    const reader = response.body.getReader();
    while (!(await reader.read()).done);
    const sql = await getSql();
    await sql`update saved_chats set unread = true where id = ${chatId} and user_id = ${userId}`;
  } catch {
    await fail("Модель не ответила").catch(() => undefined);
  }
}
