import { getSql, withTransaction, type Sql } from "@/lib/db";
import { splitChat } from "@/lib/screen/mark";
import { openText, roomScope, sealerFor } from "@/lib/seal/seal.server";
import type { CircleReaction, CircleReactionCount } from "./circle-reactions";
import { setMessageLike } from "./message-likes-core";
import { retryCircleBlobGc } from "./circle-blob-gc.server";
import { lockCirclePair, lockCircleSend } from "./circle-send-policy.server";
import { isSelfRoom } from "./circle-self.server";

type RoomKind = "dm" | "group";
type GroupAction = { action: "rename"; title: string } | { action: "add" | "remove" | "transfer"; personId: string };

export async function circleHasBlock(sql: Sql, a: string, b: string): Promise<boolean> {
  const [row] = await sql<{ blocked: boolean }>`select circle_has_block(${a}, ${b}) as blocked`;
  return row?.blocked !== false;
}

async function requireContact(sql: Sql, a: string, b: string) {
  const [row] = await sql<{ allowed: boolean }>`
    select not circle_has_block(${a}, ${b})
      and exists (
        select 1 from friend_links where status = 'accepted'
        and ((from_id = ${a} and to_id = ${b}) or (from_id = ${b} and to_id = ${a}))
      )
      and not exists (select 1 from members where user_id = ${b} and banned_at is not null)
      as allowed
  `;
  if (!row?.allowed) throw new Error("Действие доступно только друзьям");
}

async function readMemberRoom(sql: Sql, roomId: string, userId: string) {
  const [room] = await sql<{ kind: RoomKind }>`
    select r.kind from rooms r join room_members m on m.room_id = r.id and m.user_id = ${userId}
    where r.id = ${roomId}
  `;
  if (!room) throw new Error("Переписка не найдена");
  return room;
}

async function memberRoom(sql: Sql, roomId: string, userId: string) {
  const [room] = await sql<{ kind: RoomKind; title: string | null; owner: string }>`
    select r.kind, r.title, r.created_by as owner
    from rooms r join room_members m on m.room_id = r.id and m.user_id = ${userId}
    where r.id = ${roomId} for update of r
  `;
  if (!room) throw new Error("Переписка не найдена");
  return room;
}

/** Null in the private room of the reader: there is nobody else in it. */
async function dmPeer(sql: Sql, roomId: string, userId: string) {
  const [peer] = await sql<{ user_id: string }>`
    select user_id from room_members where room_id = ${roomId} and user_id <> ${userId}
    limit 1
  `;
  if (!peer && !(await isSelfRoom(sql, roomId, userId))) throw new Error("Переписка не найдена");
  return peer?.user_id ?? null;
}

async function requireVisibleRoom(sql: Sql, roomId: string, userId: string) {
  const room = await memberRoom(sql, roomId, userId);
  const peer = room.kind === "dm" ? await dmPeer(sql, roomId, userId) : null;
  if (peer && await circleHasBlock(sql, userId, peer)) throw new Error("Переписка не найдена");
  return room;
}

export async function changeCircleContact(userId: string, personId: string, action: "remove" | "block" | "unblock") {
  if (userId === personId) throw new Error("Нельзя выбрать собственный аккаунт");
  return withTransaction(async (sql) => {
    await lockCirclePair(sql, userId, personId);
    if (action === "unblock") {
      await sql`delete from circle_blocks where blocker_id = ${userId} and blocked_id = ${personId}`;
      return;
    }
    const [target] = await sql<{ id: string }>`select id from "user" where id = ${personId}`;
    if (!target) throw new Error("Участник не найден");
    if (action === "block") {
      await sql`
        insert into circle_blocks (blocker_id, blocked_id) values (${userId}, ${personId})
        on conflict do nothing
      `;
    }
    await sql`
      delete from friend_links
      where ((from_id = ${userId} and to_id = ${personId}) or (from_id = ${personId} and to_id = ${userId}))
        and (${action} = 'block' or status = 'accepted')
    `;
  });
}

export async function changeRoomMessage(
  userId: string,
  data: { roomId: string; messageId: string; action: "edit" | "delete" | "hide"; body: string },
) {
  const seal = data.action === "edit" ? await sealerFor(roomScope(data.roomId)) : null;
  await withTransaction(async (sql) => {
    await requireVisibleRoom(sql, data.roomId, userId);
    const [message] = await sql<{ user_id: string; body: string }>`
      select user_id, body from room_messages where id = ${data.messageId} and room_id = ${data.roomId} for update
    `;
    if (!message) throw new Error("Сообщение не найдено");
    if (data.action === "hide") {
      await sql`
        insert into circle_hidden_messages (user_id, message_id) values (${userId}, ${data.messageId})
        on conflict do nothing
      `;
      return;
    }
    if (message.user_id !== userId) throw new Error("Действие доступно только автору");
    if (data.action === "delete") {
      await sql`delete from room_messages where id = ${data.messageId} and room_id = ${data.roomId}`;
    } else {
      const hasCard = (value: string) => {
        const { books, posts, mega, screen } = splitChat(value);
        return Boolean(books.length || posts.length || mega.length || screen.length);
      };
      // A text edit must not create or discard a resource card.
      if (hasCard(await openText(data.messageId, message.body, sql)) || hasCard(data.body)) throw new Error("Карточки нельзя редактировать");
      const kept = seal!.text(data.messageId, data.body);
      await sql`update room_messages set body = ${kept.body}, refs = ${kept.refs}::text[], edited_at = now() where id = ${data.messageId}`;
    }
    await sql`update rooms set updated_at = now() where id = ${data.roomId}`;
  });
  if (data.action === "delete") retryCircleBlobGc();
}

async function requireCircleReactionMessage(sql: Sql, userId: string, data: { roomId: string; messageId: string }) {
  if ((await readMemberRoom(sql, data.roomId, userId)).kind === "dm") {
    const peer = await dmPeer(sql, data.roomId, userId);
    if (peer) {
      await lockCirclePair(sql, userId, peer);
      await requireContact(sql, userId, peer);
    }
  }
  await requireVisibleRoom(sql, data.roomId, userId);
  const [message] = await sql`
    select m.id from room_messages m where m.id = ${data.messageId} and m.room_id = ${data.roomId}
      and not exists (select 1 from circle_hidden_messages h where h.user_id = ${userId} and h.message_id = m.id)
    for key share of m
  `;
  if (!message) throw new Error("Сообщение недоступно");
}

export async function setCircleHeart(userId: string, data: { roomId: string; messageId: string; liked: boolean }) {
  return withTransaction(async (sql) => {
    await requireCircleReactionMessage(sql, userId, data);
    return setMessageLike(sql, userId, data);
  });
}

export async function setCircleReaction(userId: string, data: {
  roomId: string; messageId: string; reaction: CircleReaction; active: boolean;
}): Promise<CircleReactionCount[]> {
  return withTransaction(async (sql) => {
    await requireCircleReactionMessage(sql, userId, data);
    const changed = data.active ? await sql`
      insert into circle_message_reactions(message_id, user_id, reaction)
      values (${data.messageId}, ${userId}, ${data.reaction})
      on conflict do nothing returning message_id
    ` : await sql`
      delete from circle_message_reactions
      where message_id = ${data.messageId} and user_id = ${userId} and reaction = ${data.reaction}
      returning message_id
    `;
    if (changed.length) await sql`update rooms set reaction_version = reaction_version + 1 where id = ${data.roomId}`;
    return sql<CircleReactionCount>`
      select reaction, count(*)::int as count, bool_or(user_id = ${userId}) as mine
      from circle_message_reactions where message_id = ${data.messageId} group by reaction
    `;
  });
}

export async function hideCircleHistory(userId: string, roomId: string) {
  await withTransaction(async (sql) => {
    await requireVisibleRoom(sql, roomId, userId);
    await sql`
      insert into circle_hidden_messages (user_id, message_id)
      select ${userId}, id from room_messages where room_id = ${roomId}
      on conflict do nothing
    `;
    // Clearing history also acknowledges notifications already received.
    await sql`update room_members set last_read_at = now() where room_id = ${roomId} and user_id = ${userId}`;
  });
}

/** What a person does with a chat in the own list. The other side does not see any of it. "drop": the chat with its history leaves the list until a new message. */
export async function setRoomState(userId: string, roomId: string, state: "pin" | "mute" | "unread" | "drop", on: boolean) {
  if (state === "drop") {
    await hideCircleHistory(userId, roomId);
    const sql = await getSql();
    await sql`update room_members set hidden_at = now(), pinned_at = null, unread_mark = false where room_id = ${roomId} and user_id = ${userId}`;
    return;
  }
  await withTransaction(async (sql) => {
    await requireVisibleRoom(sql, roomId, userId);
    if (state === "pin") await sql`update room_members set pinned_at = case when ${on} then now() end where room_id = ${roomId} and user_id = ${userId}`;
    else if (state === "mute") await sql`update room_members set muted = ${on} where room_id = ${roomId} and user_id = ${userId}`;
    else await sql`update room_members set unread_mark = ${on}, last_read_at = case when ${on} then last_read_at else now() end where room_id = ${roomId} and user_id = ${userId}`;
  });
}

export async function forwardRoomText(userId: string, roomId: string, messageId: string, toRoomId: string) {
  await requireVisibleRoom(await getSql(), toRoomId, userId);
  const seal = await sealerFor(roomScope(toRoomId));
  const result = await withTransaction(async (sql) => {
    const ids = [...new Set([roomId, toRoomId])].sort();
    const peers = new Map<string, string>();
    for (const id of ids) {
      const peer = (await readMemberRoom(sql, id, userId)).kind === "dm" ? await dmPeer(sql, id, userId) : null;
      if (peer) peers.set(id, peer);
    }
    const lockKeys = [...new Set(peers.values())].sort();
    for (const peer of lockKeys) await lockCirclePair(sql, userId, peer);
    await lockCircleSend(sql, userId);
    for (const id of ids) await requireVisibleRoom(sql, id, userId);
    const targetPeer = peers.get(toRoomId);
    if (targetPeer) await requireContact(sql, userId, targetPeer);
    const [source] = await sql<{ body: string }>`
      select m.body from room_messages m where m.id = ${messageId} and m.room_id = ${roomId}
        and not exists (select 1 from circle_hidden_messages h where h.message_id = m.id and h.user_id = ${userId})
    `;
    const body = source && splitChat(await openText(messageId, source.body, sql)).text;
    if (!body) throw new Error("Пересылается только текст, без вложений и карточек");
    const id = crypto.randomUUID();
    const kept = seal.text(id, body);
    await sql`insert into room_messages (id, room_id, user_id, body, refs, created_at) values (${id}, ${toRoomId}, ${userId}, ${kept.body}, ${kept.refs}::text[], clock_timestamp())`;
    await sql`update rooms set updated_at = now() where id = ${toRoomId}`;
    await sql`update room_members set last_read_at = now() where room_id = ${toRoomId} and user_id = ${userId}`;
    return { id, body };
  });
  void import("./push.server").then((mod) => mod.pushRoomMessage(toRoomId, userId, result.body, false)).catch(() => undefined);
  return { id: result.id };
}

export async function modifyCircleGroup(userId: string, roomId: string, data: GroupAction) {
  await withTransaction(async (sql) => {
    if (data.action === "add") await lockCirclePair(sql, userId, data.personId);
    const room = await memberRoom(sql, roomId, userId);
    if (room.kind !== "group") throw new Error("Группа не найдена");
    if (room.owner !== userId) throw new Error("Управлять группой может только владелец");
    if (data.action === "rename") {
      await sql`update rooms set title = ${data.title}, updated_at = now() where id = ${roomId}`;
      return;
    }
    if (data.personId === userId) throw new Error("Выберите другого участника");
    if (data.action === "add") {
      await requireContact(sql, userId, data.personId);
      const [row] = await sql<{ n: number; present: boolean }>`
        select count(*) as n, coalesce(bool_or(user_id = ${data.personId}), false) as present
        from room_members where room_id = ${roomId}
      `;
      if (row?.present) return;
      if (Number(row?.n ?? 0) >= 12) throw new Error("В группе не может быть больше 12 участников");
      await sql`insert into room_members (room_id, user_id) values (${roomId}, ${data.personId}) on conflict do nothing`;
    } else if (data.action === "remove") {
      await sql`delete from room_members where room_id = ${roomId} and user_id = ${data.personId}`;
    } else {
      const [target] = await sql`select 1 from room_members where room_id = ${roomId} and user_id = ${data.personId}`;
      if (!target) throw new Error("Участник не найден");
      await sql`update rooms set created_by = ${data.personId} where id = ${roomId}`;
    }
    await sql`update rooms set updated_at = now() where id = ${roomId}`;
  });
}

export async function leaveCircleGroup(roomId: string, userId: string) {
  const deleted = await withTransaction(async (sql) => {
    const room = await memberRoom(sql, roomId, userId);
    if (room.kind !== "group") throw new Error("Из личного диалога выходить не нужно");
    await sql`delete from room_members where room_id = ${roomId} and user_id = ${userId}`;
    const [next] = await sql<{ user_id: string }>`
      select user_id from room_members where room_id = ${roomId}
      order by joined_at, user_id limit 1
    `;
    if (!next) {
      await sql`delete from rooms where id = ${roomId}`;
      return true;
    }
    await sql`
      update rooms set created_by = case when created_by = ${userId} then ${next.user_id} else created_by end,
        updated_at = now() where id = ${roomId}
    `;
    return false;
  });
  if (deleted) retryCircleBlobGc();
}
