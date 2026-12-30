import { randomBytes } from "node:crypto";
import { exposeSharedMedia, packed, parseMessages, publicTask, type SharedChat, type SharedHost } from "@/lib/ai/share-core";
import type { ChatMessage } from "@/lib/ai/types";
import { getSql } from "@/lib/db";

const COPIES = 40;

/** A copy of a conversation with everything the agent did in it. Later changes of the conversation do not reach the copy. */
export async function publishCopy(userId: string, chat: { title: string; messages: ChatMessage[] }): Promise<{ id: string }> {
  const messages: ChatMessage[] = [];
  for (const message of chat.messages) {
    if (!message.taskId || message.task) { messages.push(message); continue; }
    const { readTask } = await import("@/lib/ai/tasks/run.server");
    const found = await readTask(userId, message.taskId).catch(() => null);
    const task = found && found !== "same" ? publicTask(found) : null;
    messages.push(task ? { ...message, task } : message);
  }
  const sql = await getSql();
  const id = randomBytes(18).toString("base64url");
  await sql`
    insert into shared_chats (id, user_id, title, messages)
    values (${id}, ${userId}, ${chat.title}, ${packed(messages)}::jsonb)
  `;
  await sql`
    delete from shared_chats
    where user_id = ${userId}
      and id not in (
        select id from shared_chats
        where user_id = ${userId}
        order by created_at desc
        limit ${COPIES}
      )
  `;
  return { id };
}

/** The assistant of the author as the author sees it now. Nothing else of the account is read. */
async function hostOf(userId: string): Promise<SharedHost> {
  const [{ readAiSettings, readWornLook }, { readAssistantName }, { personaShopOf }] = await Promise.all([import("@/lib/ai/ai-settings.server"), import("@/lib/ai/assistant-name.server"), import("@/lib/social/personas")]);
  const [settings, look, name, shop] = await Promise.all([
    readAiSettings(userId).catch(() => null), readWornLook(userId).catch(() => null), readAssistantName(userId, userId).catch(() => null), personaShopOf(userId).catch(() => null),
  ]);
  const persona = shop?.items.find((item) => item.id === shop.activeId);
  return { look: look?.code?.length ? look.code : null, face: (settings?.face as SharedHost["face"] | undefined) ?? "pebble", persona: persona?.id ?? "", name: name || persona?.name || "" };
}

export async function readCopy(token: string): Promise<SharedChat | null> {
  const sql = await getSql();
  const [row] = await sql<{ user_id: string; title: string; messages: unknown; created_ms: number | string }>`
    select title, user_id, messages, (extract(epoch from created_at) * 1000) as created_ms
    from shared_chats where id = ${token} limit 1
  `;
  if (!row) return null;
  const messages = exposeSharedMedia(parseMessages(row.messages), token);
  if (!messages.length) return null;
  const host = await hostOf(row.user_id).catch((): SharedHost => ({ look: null, face: "pebble", persona: "", name: "" }));
  return { title: row.title, createdAt: Math.round(Number(row.created_ms)), messages, host };
}

/** May this file be read by the address of the copy: it stands in the copy, and the copy belongs to the owner of the file. */
export async function copyOpensFile(token: string, ownerId: string, id: string): Promise<boolean> {
  const { DISK_ID, shareReferencesDisk } = await import("@/lib/social/disk-path");
  if (!DISK_ID.test(token)) return false;
  const sql = await getSql();
  const [row] = await sql<{ messages: unknown }>`select messages from shared_chats where id = ${token} and user_id = ${ownerId} limit 1`;
  if (!row) return false;
  try { return shareReferencesDisk(typeof row.messages === "string" ? JSON.parse(row.messages) : row.messages, id); } catch { return false; }
}
