import { getSql } from "@/lib/db";
import { assertAssistantNameOwner, cleanAssistantName } from "./assistant-name";

export async function readAssistantName(sessionId: string, expectedAccount: string): Promise<string | null> {
  assertAssistantNameOwner(sessionId, expectedAccount);
  const sql = await getSql();
  const [row] = await sql<{ name: string }>`select name from assistant_names where user_id = ${sessionId}`;
  return row?.name ?? null;
}

export async function writeAssistantName(sessionId: string, expectedAccount: string, value: string): Promise<string | null> {
  assertAssistantNameOwner(sessionId, expectedAccount);
  const name = cleanAssistantName(value);
  const sql = await getSql();
  if (!name) {
    await sql`delete from assistant_names where user_id = ${sessionId}`;
    return null;
  }
  await sql`
    insert into assistant_names (user_id, name) values (${sessionId}, ${name})
    on conflict (user_id) do update set name = excluded.name
  `;
  return name;
}
