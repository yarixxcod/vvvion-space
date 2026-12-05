import type { Sql } from "@/lib/db";

/**
 * Serialize the short transactions that change roles/bans. A transaction started
 * by an admin who has since lost their privileges must not change another role.
 */
export async function lockMemberAdministration(sql: Sql, actorId: string) {
  const guard = await sql<{ id: number }>`select id from member_guard where id = 1 for update`;
  if (!guard.length) throw new Error("Защита управления участниками недоступна");
  const [actor] = await sql<{ permitted: boolean }>`
    select exists (select 1 from members where user_id = ${actorId} and role = 'admin' and banned_at is null)
      and not exists (select 1 from account_limits where user_id = ${actorId} and suspended_until > now()) as permitted
  `;
  if (!actor?.permitted) throw new Error("Недостаточно прав");
}
