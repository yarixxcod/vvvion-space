import type { Sql } from "@/lib/db";

/** Use on a transaction client, immediately before writing the messages/files.
 *  Share one serialization key across text, inline files, and place attachments. */
export async function lockCircleSend(sql: Sql, userId: string, { messages = 1, files = 0 }: {
  messages?: number;
  files?: number;
} = {}): Promise<void> {
  await sql`select pg_advisory_xact_lock(57101, hashtext(${userId})) is null`;
  if (messages) {
    const recent = await sql<{ n: number }>`
      select count(*) as n from room_messages
      where user_id = ${userId} and created_at > now() - interval '10 minutes'
    `;
    if (Number(recent[0]?.n ?? 0) + messages > 40) {
      throw new Error("Слишком много сообщений. Подождите немного.");
    }
  }
  if (files) {
    const recent = await sql<{ n: number }>`
      select count(*) as n from room_files
      where user_id = ${userId} and created_at > now() - interval '10 minutes'
    `;
    if (Number(recent[0]?.n ?? 0) + files > 12) {
      throw new Error("Слишком много файлов. Подождите немного.");
    }
  }
}

/** Serialize relationship changes against a concurrent direct send. */
export async function lockCirclePair(sql: Sql, first: string, second: string): Promise<void> {
  const key = JSON.stringify([first, second].sort());
  await sql`select pg_advisory_xact_lock(57102, hashtext(${key})) is null`;
}
