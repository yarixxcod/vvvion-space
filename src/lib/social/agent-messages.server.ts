import type { Sql } from "../db.ts";
import type { Cursor } from "../mobile/http.ts";

export type AgentMessage = { id: string; title: string; body: string; at: string };

export function queryAgentMessages(sql: Sql, userId: string, limit: number, cursor?: Cursor | null) {
  return sql.query<AgentMessage>(`
    select id, title, body, created_at::text as at from circle_agent_messages
    where (recipient_id = $1 or recipient_id is null)
      and ($2::timestamptz is null or (created_at, id) < ($2::timestamptz, $3::text))
    order by created_at desc, id desc limit $4
  `, [userId, cursor?.at ?? null, cursor?.id ?? null, limit]);
}
