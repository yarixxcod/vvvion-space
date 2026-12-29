import type { Sql } from "@/lib/db";
import { sealerFor, ticketScope } from "@/lib/seal/seal.server";

export type TicketChange = { id: string; status: string; priority: string; assign: boolean; assigneeId: string | null };

export async function changeTicketFields(sql: Sql, change: TicketChange): Promise<boolean> {
  // Blank and null explicitly clear a selection; absent assigneeId does not touch it.
  const rows = await sql<{ user_id: string }>`
    update support_tickets set
      status = case when ${change.status} = '' then status else ${change.status} end,
      priority = case when ${change.priority} = '' then priority else ${change.priority} end,
      assignee_id = case when ${change.assign} then ${change.assigneeId} else assignee_id end,
      closed_at = case when ${change.status} in ('solved', 'closed')
                          then case when status in ('solved', 'closed') then coalesce(closed_at, now()) else now() end
                        when ${change.status} <> '' then null else closed_at end,
      updated_at = now()
    where id = ${change.id}
    returning user_id
  `;
  return rows.length > 0;
}

/** Caller holds the ticket lock from the start of the reply transaction. */
export async function addAdminTicketMessage(sql: Sql, id: string, staff: string, body: string, internal: boolean) {
  const messageId = crypto.randomUUID();
  const kept = (await sealerFor(ticketScope(id), sql)).text(messageId, body).body;
  await sql`
    insert into support_messages (id, ticket_id, author_id, body, internal)
    values (${messageId}, ${id}, ${staff}, ${kept}, ${internal})
  `;
  // A private note changes neither public ticket state nor the overdue clock.
  if (!internal) await sql`
    update support_tickets set status = 'waiting', assignee_id = coalesce(assignee_id, ${staff}),
      closed_at = null, updated_at = now()
    where id = ${id}
  `;
}

export async function claimReportForStaff(sql: Sql, id: string, staff: string): Promise<boolean> {
  const rows = await sql<{ id: string }>`
    update content_reports set status = 'open', assignee_id = ${staff}, updated_at = now()
    where id = ${id} and status in ('new', 'open') and (assignee_id is null or assignee_id = ${staff})
    returning id
  `;
  return rows.length > 0;
}

/** Remove only the restriction still represented by this exact decision. */
export async function liftAppealedRestriction(sql: Sql, actionId: string, kind: string): Promise<boolean> {
  const rows = kind === "ban" ? await sql<{ user_id: string }>`
    update members x set banned_at = null from moderation_actions m
    where m.id = ${actionId} and m.kind = 'ban' and x.user_id = m.target_user_id and x.banned_at = m.created_at
    returning x.user_id
  ` : kind === "suspend" ? await sql<{ user_id: string }>`
    update account_limits x set suspended_until = null from moderation_actions m
    where m.id = ${actionId} and m.kind = 'suspend' and x.user_id = m.target_user_id
      and x.suspended_until = m.until_at and x.suspended_until > now()
    returning x.user_id
  ` : kind === "limit_posts" ? await sql<{ user_id: string }>`
    update account_limits x set posts_until = null from moderation_actions m
    where m.id = ${actionId} and m.kind = 'limit_posts' and x.user_id = m.target_user_id
      and x.posts_until = m.until_at and x.posts_until > now()
    returning x.user_id
  ` : [];
  return rows.length > 0;
}

export async function overdueTickets(sql: Sql, assignee: string): Promise<number> {
  const rows = await sql<{ n: number }>`
    select count(*)::int as n from support_tickets
    where status in ('new', 'open', 'waiting') and updated_at < now() - interval '2 days'
      and (${assignee} = '' or assignee_id = ${assignee})
  `;
  return Number(rows[0]?.n ?? 0);
}

export async function readDeskReports(sql: Sql, staffId: string, data: { filter: string; q: string; page: number }) {
  const pattern = `%${data.q}%`;
  return sql<{
    id: string;
    target_type: string;
    target_id: string;
    reason: string;
    comment: string;
    snapshot: string;
    status: string;
    priority: string;
    created_at: string;
    author: string;
    target_name: string | null;
    target_email: string | null;
    assignee: string | null;
    assigned_to_me: boolean;
  }>`
    select r.id, r.target_type, r.target_id, r.reason, r.comment, r.snapshot, r.status, r.priority,
           r.created_at::text as created_at, coalesce(u.name, 'Участник') as author,
           u.name as target_name, u.email as target_email,
           case when r.assignee_id is not null then coalesce(staff.name, 'Модератор') else null end as assignee,
           coalesce(r.assignee_id = ${staffId}, false) as assigned_to_me
    from content_reports r
    left join "user" u on u.id = r.author_id
    left join "user" staff on staff.id = r.assignee_id
    where (
      (${data.filter} = 'new' and r.status = 'new') or
      (${data.filter} = 'open' and r.status = 'open') or
      (${data.filter} = 'high' and r.priority = 'high' and r.status in ('new', 'open')) or
      (${data.filter} = 'user' and r.target_type = 'user' and r.status in ('new', 'open')) or
      (${data.filter} = 'post' and r.target_type = 'post' and r.status in ('new', 'open')) or
      (${data.filter} = 'message' and r.target_type = 'message' and r.status in ('new', 'open')) or
      (${data.filter} = 'mine' and r.assignee_id = ${staffId} and r.status in ('new', 'open')) or
      (${data.filter} = 'free' and r.assignee_id is null and r.status in ('new', 'open')) or
      (${data.filter} = 'assigned' and r.assignee_id is not null and r.assignee_id <> ${staffId} and r.status in ('new', 'open')) or
      (${data.filter} = 'done' and r.status in ('done', 'rejected'))
    )
    and (${data.q} = '' or r.snapshot ilike ${pattern} or r.comment ilike ${pattern})
    order by case when r.priority = 'high' then 0 else 1 end,
      case when ${data.filter} in ('free', 'mine', 'assigned') then r.created_at end asc, r.created_at desc, r.id
    limit 20 offset ${data.page * 20}
  `;
}

export async function readPendingAppeals(sql: Sql) {
  return sql<{ id: string; body: string; status: string; created_at: string; kind: string; name: string; can_lift: boolean }>`
    select a.id, a.body, a.status, a.created_at::text as created_at, m.kind, coalesce(u.name, 'Участник') as name,
           coalesce(case m.kind
             when 'ban' then member.banned_at = m.created_at
             when 'suspend' then limits.suspended_until = m.until_at and limits.suspended_until > now()
             when 'limit_posts' then limits.posts_until = m.until_at and limits.posts_until > now()
             else false end, false) as can_lift
    from moderation_appeals a
    join moderation_actions m on m.id = a.action_id
    left join "user" u on u.id = a.user_id
    left join members member on member.user_id = m.target_user_id
    left join account_limits limits on limits.user_id = m.target_user_id
    where a.status = 'new'
    order by a.created_at asc
    limit 30
  `;
}

export async function readActiveSanctions(sql: Sql) {
  return sql<{ id: string; name: string; email: string; banned: boolean; posts_until: string | null; suspended_until: string | null }>`
    select u.id, coalesce(u.name, 'Участник') as name, u.email, (m.banned_at is not null) as banned,
           (case when a.posts_until > now() then a.posts_until end)::text as posts_until,
           (case when a.suspended_until > now() then a.suspended_until end)::text as suspended_until
    from "user" u left join members m on m.user_id = u.id left join account_limits a on a.user_id = u.id
    where m.banned_at is not null or a.posts_until > now() or a.suspended_until > now()
    order by (m.banned_at is not null) desc, u.name, u.id limit 100
  `;
}
