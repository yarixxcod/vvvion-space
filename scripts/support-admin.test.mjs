import assert from "node:assert/strict";
import { createServer } from "vite";

delete process.env.DATABASE_URL;
process.env.PGLITE_DATA_DIR = "memory";
const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom" });
try {
  const { getSql, withTransaction } = await vite.ssrLoadModule("/src/lib/db.ts");
  const { addAdminTicketMessage, changeTicketFields, claimReportForStaff, liftAppealedRestriction, overdueTickets, readActiveSanctions, readDeskReports, readPendingAppeals } =
    await vite.ssrLoadModule("/src/lib/social/support-admin.server.ts");
  const sql = await getSql();
  await sql`
    insert into support_tickets (id, user_id, category, subject, status, assignee_id, created_at, updated_at, closed_at)
    values ('closed', 'test-user', 'other', 'Test', 'solved', 'staff-a', now() - interval '32 days', now() - interval '30 days', now() - interval '30 days'),
           ('overdue', 'test-user', 'other', 'Another Test', 'open', 'staff-b', now() - interval '32 days', now() - interval '30 days', null)
  `;
  const state = async (id) => (await sql`select status, assignee_id, updated_at::text, closed_at::text from support_tickets where id = ${id}`)[0];
  const closed = await state("closed");
  const overdue = await state("overdue");
  await withTransaction(async (tx) => {
    await addAdminTicketMessage(tx, "closed", "staff-b", "Internal note about closed issue", true);
    await addAdminTicketMessage(tx, "overdue", "staff-a", "Internal note about old issue", true);
  });
  assert.deepEqual(await state("closed"), closed);
  assert.deepEqual(await state("overdue"), overdue);
  assert.equal((await sql`select count(*)::int as n from support_messages where internal`)[0].n, 2);
  assert.equal(await overdueTickets(sql, ""), 1);
  assert.equal(await overdueTickets(sql, "staff-b"), 1);
  assert.equal(await overdueTickets(sql, "staff-a"), 0);

  const change = { id: "closed", status: "", priority: "high", assign: false, assigneeId: null };
  assert.equal(await changeTicketFields(sql, change), true);
  assert.equal((await state("closed")).assignee_id, "staff-a");
  assert.equal((await state("closed")).closed_at, closed.closed_at);
  await changeTicketFields(sql, { ...change, status: "open", assign: true });
  assert.equal((await state("closed")).status, "open");
  assert.equal((await state("closed")).closed_at, null);
  assert.equal((await state("closed")).assignee_id, null);
  await withTransaction((tx) => addAdminTicketMessage(tx, "closed", "staff-b", "Public reply", false));
  assert.equal((await state("closed")).assignee_id, "staff-b");
  assert.equal((await state("closed")).status, "waiting");

  await sql`insert into content_reports (id, reporter_id, target_type, target_id, reason, priority, created_at) values
    ('report', 'reporter', 'post', 'test-post', 'spam', 'normal', now() - interval '9 days'),
    ('urgent', 'reporter', 'post', 'urgent-post', 'threat', 'high', now() - interval '1 day'),
    ('oldest', 'reporter', 'post', 'oldest-post', 'spam', 'normal', now() - interval '10 days')
  `;
  const queue = async (staff, filter) => (await readDeskReports(sql, staff, { filter, q: "", page: 0 })).map((row) => row.id);
  assert.deepEqual(await queue("staff-a", "free"), ["urgent", "oldest", "report"]);
  assert.equal(await claimReportForStaff(sql, "report", "staff-a"), true);
  assert.equal(await claimReportForStaff(sql, "report", "staff-a"), true);
  assert.equal(await claimReportForStaff(sql, "report", "staff-b"), false);
  assert.deepEqual(await queue("staff-a", "free"), ["urgent", "oldest"]);
  assert.deepEqual(await queue("staff-a", "mine"), ["report"]);
  assert.deepEqual(await queue("staff-b", "assigned"), ["report"]);
  assert.equal((await sql`select assignee_id from content_reports where id = 'report'`)[0].assignee_id, "staff-a");
  await sql`update content_reports set status = 'done' where id = 'report'`;
  assert.equal(await claimReportForStaff(sql, "report", "staff-a"), false);

  await sql`insert into "user" (id, name, email, "emailVerified") values ('test-user', 'Test User', 'test-user@example.test', true)`;
  await withTransaction(async (tx) => {
    await tx`insert into members (user_id, role, banned_at) values ('test-user', 'member', now())`;
    await tx`insert into account_limits(user_id, posts_until, suspended_until) values ('test-user', now() + interval '2 days', now() + interval '3 days')`;
    await tx`insert into moderation_actions(id, actor_id, target_user_id, kind, reason, until_at)
      values ('ban', 'staff-a', 'test-user', 'ban', 'test', null),
             ('post', 'staff-a', 'test-user', 'delete_post', 'test', null),
             ('earlier', 'staff-a', 'test-user', 'suspend', 'test', now() + interval '1 day'),
             ('current', 'staff-b', 'test-user', 'suspend', 'test', now() + interval '3 days')`;
  });
  await sql`insert into moderation_appeals (id, action_id, user_id, body) values
    ('a-ban', 'ban', 'test-user', 'Test'), ('a-current', 'current', 'test-user', 'Test'),
    ('a-old', 'earlier', 'test-user', 'Test'), ('a-post', 'post', 'test-user', 'Test')
  `;
  const appealLiftFlags = async () => Object.fromEntries((await readPendingAppeals(sql)).map((appeal) => [appeal.id, appeal.can_lift]));
  assert.deepEqual(await appealLiftFlags(), { "a-ban": true, "a-current": true, "a-old": false, "a-post": false });
  assert.equal((await readActiveSanctions(sql))[0]?.banned, true);
  assert.equal(await liftAppealedRestriction(sql, "post", "delete_post"), false);
  assert.equal(await liftAppealedRestriction(sql, "earlier", "suspend"), false);
  assert.equal(await liftAppealedRestriction(sql, "current", "suspend"), true);
  assert.equal(await liftAppealedRestriction(sql, "current", "suspend"), false);
  assert.ok((await sql`select banned_at from members where user_id = 'test-user'`)[0].banned_at);
  const [limits] = await sql`select posts_until, suspended_until from account_limits where user_id = 'test-user'`;
  assert.ok(limits.posts_until);
  assert.equal(limits.suspended_until, null);
  assert.deepEqual(await appealLiftFlags(), { "a-ban": true, "a-current": false, "a-old": false, "a-post": false });
  assert.equal(await liftAppealedRestriction(sql, "ban", "ban"), true);
  assert.equal((await sql`select banned_at from members where user_id = 'test-user'`)[0].banned_at, null);
} finally {
  await vite.close();
}
