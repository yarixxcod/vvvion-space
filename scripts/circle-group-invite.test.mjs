import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { createServer } from "vite";

delete process.env.DATABASE_URL;
process.env.PGLITE_DATA_DIR = "memory";
const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom" });
try {
  const { getSql } = await vite.ssrLoadModule("/src/lib/db.ts");
  const { issueCircleInvite, redeemCircleInvite, revokeCircleInvite } =
    await vite.ssrLoadModule("/src/lib/social/circle-invite.server.ts");
  const sql = await getSql();
  const names = ["invite-owner", "invite-member", "invite-friend", "invite-other", "invite-stranger"];
  const [owner, member, friend, other, stranger] = names;
  for (const id of names) {
    await sql`insert into "user" (id, name, email, "emailVerified") values (${id}, ${id}, ${id + "@example.test"}, true)`;
  }
  for (const id of [friend, other]) {
    await sql`insert into friend_links (from_id, to_id, status) values (${owner}, ${id}, 'accepted')`;
  }
  const group = randomUUID();
  await sql`insert into rooms (id, kind, title, created_by) values (${group}, 'group', 'Group', ${owner})`;
  await sql`insert into room_members (room_id, user_id) values (${group}, ${owner}), (${group}, ${member})`;
  const denied = /Приглашение недоступно/;
  await assert.rejects(issueCircleInvite(member, group, friend), denied);
  await assert.rejects(issueCircleInvite(owner, group, stranger), denied);
  await assert.rejects(issueCircleInvite(owner, group, member), denied);

  let { token } = await issueCircleInvite(owner, group, friend);
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal((await sql`select token_hash from circle_group_invites where room_id = ${group}`)[0].token_hash,
    createHash("sha256").update(token).digest("hex"));
  await assert.rejects(redeemCircleInvite(other, token), denied);
  await assert.rejects(revokeCircleInvite(other, group), denied);
  await sql`insert into circle_blocks (blocker_id, blocked_id) values (${member}, ${friend})`;
  await assert.rejects(redeemCircleInvite(friend, token), denied);
  await sql`delete from circle_blocks where blocker_id = ${member} and blocked_id = ${friend}`;

  await sql`insert into members (user_id, banned_at) values (${friend}, now())`;
  await assert.rejects(redeemCircleInvite(friend, token), denied);
  await sql`update members set banned_at = null where user_id = ${friend}`;
  assert.deepEqual(await redeemCircleInvite(friend, token), { id: group });
  await assert.rejects(redeemCircleInvite(friend, token), denied);
  assert.equal((await sql`select count(*)::int as n from room_members where room_id = ${group}`)[0].n, 3);

  ({ token } = await issueCircleInvite(owner, group, other));
  await revokeCircleInvite(owner, group);
  await assert.rejects(redeemCircleInvite(other, token), denied);

  ({ token } = await issueCircleInvite(owner, group, other));
  await sql`update circle_group_invites set expires_at = now() - interval '1 second' where room_id = ${group}`;
  await assert.rejects(redeemCircleInvite(other, token), denied);
  const expired = token;
  ({ token } = await issueCircleInvite(owner, group, other));
  await assert.rejects(redeemCircleInvite(other, expired), denied);
  await sql`update rooms set created_by = ${member} where id = ${group}`;
  await sql`update rooms set created_by = ${owner} where id = ${group}`;
  await assert.rejects(redeemCircleInvite(other, token), denied);

  ({ token } = await issueCircleInvite(owner, group, other));
  for (let index = 0; index < 9; index++) {
    const id = "invite-extra-" + index;
    await sql`insert into "user" (id, name, email, "emailVerified") values (${id}, ${id}, ${id + "@example.test"}, true)`;
    await sql`insert into room_members (room_id, user_id) values (${group}, ${id})`;
  }
  await assert.rejects(redeemCircleInvite(other, token), denied);
  assert.equal((await sql`select count(*)::int as n from room_members where room_id = ${group}`)[0].n, 12);
  console.log("Circle group link: recipient, expiry, revocation, blocks, bans, ownership and room cap passed");
} finally {
  await vite.close();
}
