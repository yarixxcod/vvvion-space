import { getSql, type Sql } from "@/lib/db";

export async function agentAccount(sql?: Sql): Promise<{ id: string; image: string | null } | null> {
  const db = sql ?? await getSql();
  const rows = await db<{ id: string; image: string | null }>`
    select u.id, u.image from circle_agent a join "user" u on u.id = a.user_id
  `;
  return rows[0] ?? null;
}

export async function assertAgentRecipient(userId: string, sql?: Sql) {
  if ((await agentAccount(sql))?.id === userId) throw new Error("VVVion Agent принимает только служебные сообщения.");
}

export async function recordAgentNotice(userId: string, kind: string, payload: { id: string; title: string; body: string }) {
  const sql = await getSql();
  const id = `notice:${JSON.stringify([userId, kind, payload.id, payload.title, payload.body])}`;
  const { createHash } = await import("node:crypto");
  const key = createHash("sha256").update(id).digest("hex");
  await sql`
    insert into circle_agent_messages (id, recipient_id, title, body)
    select ${key}, u.id, ${payload.title.slice(0, 160)}, ${payload.body.slice(0, 2000)}
    from "user" u where u.id = ${userId}
    on conflict (id) do nothing
  `;
}
