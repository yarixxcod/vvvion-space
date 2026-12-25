import type { Sql } from "@/lib/db";

/** The room a person keeps for themselves: a dm with one member. Its key can never belong to a pair. */
export const selfKey = (userId: string) => `self:${userId}`;

export async function isSelfRoom(sql: Sql, roomId: string, userId: string): Promise<boolean> {
  const rows = await sql<{ id: string }>`select id from rooms where id = ${roomId} and dm_key = ${selfKey(userId)}`;
  return rows.length > 0;
}

export async function openSelfRoom(sql: Sql, userId: string): Promise<{ id: string }> {
  const key = selfKey(userId);
  const made = await sql<{ id: string }>`
    insert into rooms (id, kind, dm_key, created_by) values (${crypto.randomUUID()}, 'dm', ${key}, ${userId})
    on conflict (dm_key) do nothing returning id
  `;
  const id = (made[0] ?? (await sql<{ id: string }>`select id from rooms where dm_key = ${key}`)[0])?.id;
  if (!id) throw new Error("Переписка не найдена");
  await sql`insert into room_members (room_id, user_id) values (${id}, ${userId}) on conflict do nothing`;
  return { id };
}
