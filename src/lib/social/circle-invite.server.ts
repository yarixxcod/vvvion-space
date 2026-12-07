import { createHash, randomBytes } from "node:crypto";
import { withTransaction, type Sql } from "@/lib/db";
import { lockCirclePair } from "./circle-send-policy.server";

const unavailable = () => new Error("Приглашение недоступно");
const groupSize = 12;
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

async function lockRoom(sql: Sql, roomId: string) {
  const [room] = await sql<{ ownerId: string }>`
    select created_by as "ownerId" from rooms
    where id = ${roomId} and kind = 'group' for update
  `;
  if (!room) throw unavailable();
  return room;
}

async function requireOwner(sql: Sql, roomId: string, userId: string) {
  const room = await lockRoom(sql, roomId);
  const [owner] = await sql`
    select 1 from room_members where room_id = ${roomId} and user_id = ${userId}
  `;
  if (room.ownerId !== userId || !owner) throw unavailable();
}

async function readMembers(sql: Sql, roomId: string) {
  const members = await sql<{ user_id: string }>`select user_id from room_members where room_id = ${roomId}`;
  return members.map(({ user_id: id }) => id);
}

async function requireEligible(sql: Sql, roomId: string, owner: string, recipient: string) {
  const [row] = await sql<{ allowed: boolean }>`
    select exists (select 1 from "user" where id = ${recipient})
      and exists (
        select 1 from friend_links where status = 'accepted' and
          ((from_id = ${owner} and to_id = ${recipient}) or (from_id = ${recipient} and to_id = ${owner}))
      )
      and not exists (select 1 from members where user_id in (${recipient}, ${owner}) and banned_at is not null)
      and not exists (select 1 from account_limits where user_id in (${recipient}, ${owner}) and suspended_until > now())
      and not exists (select 1 from circle_agent where user_id = ${recipient})
      and not exists (
        select 1 from room_members m where m.room_id = ${roomId} and circle_has_block(m.user_id, ${recipient})
      ) as allowed
  `;
  if (!row?.allowed) throw unavailable();
}

export async function issueCircleInvite(userId: string, roomId: string, recipientId: string) {
  if (userId === recipientId) throw unavailable();
  const token = randomBytes(32).toString("base64url");
  return withTransaction(async (sql) => {
    await lockCirclePair(sql, userId, recipientId);
    await requireOwner(sql, roomId, userId);
    const members = await readMembers(sql, roomId);
    if (members.length >= groupSize || members.includes(recipientId)) throw unavailable();
    await requireEligible(sql, roomId, userId, recipientId);
    await sql`
      insert into circle_group_invites (room_id, issuer_id, recipient_id, token_hash, expires_at)
      values (${roomId}, ${userId}, ${recipientId}, ${hashToken(token)}, clock_timestamp() + interval '24 hours')
      on conflict (room_id) do update set issuer_id = excluded.issuer_id, recipient_id = excluded.recipient_id,
        token_hash = excluded.token_hash, expires_at = excluded.expires_at
    `;
    return { token };
  });
}

export async function revokeCircleInvite(userId: string, roomId: string) {
  return withTransaction(async (sql) => {
    await requireOwner(sql, roomId, userId);
    await sql`delete from circle_group_invites where room_id = ${roomId}`;
    return { ok: true as const };
  });
}

export async function redeemCircleInvite(userId: string, token: string) {
  const hash = hashToken(token);
  return withTransaction(async (sql) => {
    const [hint] = await sql<{ roomId: string; ownerId: string }>`
      select room_id as "roomId", issuer_id as "ownerId"
      from circle_group_invites where token_hash = ${hash}
      and recipient_id = ${userId} and expires_at > clock_timestamp()
    `;
    if (!hint) throw unavailable();
    const { roomId, ownerId } = hint;
    const observed = new Set(await readMembers(sql, roomId));
    // Match the pair-before-room order used by add/forward/block. Recheck
    // membership after the room lock; never acquire another pair lock there.
    for (const member of [...observed].sort()) {
      if (member !== userId) await lockCirclePair(sql, userId, member);
    }
    await requireOwner(sql, roomId, ownerId);
    const members = await readMembers(sql, roomId);
    if (members.some((id) => !observed.has(id))) throw unavailable();
    await requireEligible(sql, roomId, ownerId, userId);
    if (members.length >= groupSize && !members.includes(userId)) throw unavailable();
    const [consumed] = await sql`
      delete from circle_group_invites where room_id = ${roomId} and token_hash = ${hash}
        and issuer_id = ${ownerId} and recipient_id = ${userId} and expires_at > clock_timestamp()
      returning room_id
    `;
    if (!consumed) throw unavailable();
    await sql`insert into room_members (room_id, user_id) values (${roomId}, ${userId}) on conflict do nothing`;
    return { id: roomId };
  });
}
