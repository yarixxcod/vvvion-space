import { isRoundNote } from "@/lib/social/round-note";
import { parseCircleReaction, type CircleReactionCount } from "@/lib/social/circle-reactions";
import { peopleQuery, peopleLike } from "@/lib/social/people-query";
import { createServerFn, createServerOnlyFn } from "@tanstack/react-start";
import { getSql, withTransaction, type Sql } from "@/lib/db";
import { lockCircleSend, lockCirclePair } from "./circle-send-policy.server";
import { isSelfRoom, openSelfRoom, selfKey } from "./circle-self.server";
import { authMiddleware } from "@/lib/auth/middleware";
import { grantAchievement } from "@/lib/social/achievements";
import { assertActive } from "@/lib/social/access";
import { stickerCode } from "@/lib/stickers";
import { cardWords, bookMark, megaMark, postMark, screenMark, splitChat } from "@/lib/screen/mark";

export type Person = { handle?: string | null; id: string; name: string; image: string | null };

export type FoundPerson = Person & {
  relation: "none" | "pending-out" | "pending-in" | "friend";
};

export type RoomSummary = {
  id: string;
  kind: "dm" | "group";
  title: string;
  preview: string;
  at: string;
  unread: number;
  image: string | null;
  peerId: string | null;
  /** The other person has the messenger open. Known only for direct chats. */
  online?: boolean;
  /** The last message is the reader's own. */
  mine?: boolean;
  /** Something was ever attached here. */
  files?: boolean;
  /** The private room of the reader. */
  saved?: boolean;
  pinned?: boolean;
  /** No notifications from this chat. */
  muted?: boolean;
};

export type FileMeta = { id: string; name: string; mime: string; size: number; blob?: boolean };

export type RoomMessage = {
  id: string;
  userId: string;
  name: string;
  image: string | null;
  body: string;
  mine: boolean;
  createdAt: string;
  read?: boolean;
  readBy?: number;
  readerCount?: number;
  likes?: number;
  liked?: boolean;
  reactions?: CircleReactionCount[];
  files: FileMeta[];
  editedAt?: string;
  replyTo?: { id: string; body: string; name: string };
};

const ALLOWED = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "application/pdf",
  "text/plain",
  "application/zip",
  "application/x-zip-compressed",
  "audio/mpeg",
  "audio/mp4",
  "audio/webm",
  "video/mp4",
  "video/webm",
]);

function fail(err: unknown): never {
  if (err instanceof Error && err.message.length > 0 && err.message.length < 180 && !/sql|syntax|relation|password/i.test(err.message)) {
    throw err;
  }
  console.error("[circle]", err);
  throw new Error("Чаты сейчас недоступны");
}

function asId(value: unknown, label = "Участник не найден"): string {
  if (typeof value !== "string") throw new Error(label);
  const id = value.trim();
  if (!id || id.length > 128 || /[\s"'<>]/.test(id)) throw new Error(label);
  return id;
}

function previewLine(body: string | null): string {
  if (!body) return "Нет сообщений";
  if (stickerCode(body)) return "Стикер";
  const parts = splitChat(body);
  const labels = cardWords(parts);
  const text = parts.text.replace(/\s+/g, " ").trim();
  if (text && labels) return `${labels}. ${text}`.slice(0, 140);
  if (labels) return labels;
  return text.slice(0, 140) || "Сообщение";
}

function fileLine(name: string, mime: string): string {
  if (/^voice\.|\.(?:ogg|opus)$/i.test(name) && /^(?:audio|video|application)\//i.test(mime)) return "Голосовое сообщение";
  if (isRoundNote(name, mime)) return "Видеосообщение";
  if (mime.startsWith("image/")) return "Фото";
  return name.slice(0, 140);
}

function cleanName(value: string) {
  return value.replace(/[^\p{L}\p{N}._ ()-]+/gu, "").trim().slice(0, 80) || "файл";
}

function decodeFile(raw: string, mime: string): { b64: string; size: number } {
  const b64 = raw.replace(/\s/g, "").replace(/^data:[^,]+,/, "");
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(b64) || b64.length > 1_800_000) {
    throw new Error("Файл не удалось прочитать");
  }
  const bytes = Buffer.from(b64, "base64");
  if (bytes.length < 1 || bytes.length > 1_200_000) throw new Error("Файл больше 1,2 МБ");
  if (!ALLOWED.has(mime)) throw new Error("Этот тип файла нельзя отправить");
  if (!magicOk(bytes, mime)) throw new Error("Файл не похож на заявленный тип");
  return { b64, size: bytes.length };
}

function magicOk(bytes: Buffer, mime: string): boolean {
  const b = bytes;
  if (mime === "image/jpeg") return b[0] === 0xff && b[1] === 0xd8;
  if (mime === "image/png") return b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
  if (mime === "image/gif") return b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46;
  if (mime === "image/webp") return b.length > 12 && b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP";
  if (mime === "application/pdf") return b.toString("ascii", 0, 4) === "%PDF";
  if (mime === "application/zip" || mime === "application/x-zip-compressed") return b[0] === 0x50 && b[1] === 0x4b;
  if (mime === "text/plain") return !b.includes(0);
  return true;
}

async function friendsOf(userId: string): Promise<Set<string>> {
  const sql = await getSql();
  const rows = await sql<{ from_id: string; to_id: string }>`
    select from_id, to_id from friend_links
    where status = 'accepted' and (from_id = ${userId} or to_id = ${userId})
      and not circle_has_block(from_id, to_id)
    limit 400
  `;
  const set = new Set<string>();
  for (const row of rows) set.add(row.from_id === userId ? row.to_id : row.from_id);
  set.delete(userId);
  return set;
}

async function isFriend(sql: Sql, me: string, other: string): Promise<boolean> {
  const { assertAgentRecipient } = await import("./circle-agent.server");
  await assertAgentRecipient(other, sql);
  const rows = await sql<{ n: number }>`
    select count(*) as n from friend_links
    where status = 'accepted'
      and not circle_has_block(${me}, ${other})
      and ((from_id = ${me} and to_id = ${other}) or (from_id = ${other} and to_id = ${me}))
  `;
  return Number(rows[0]?.n ?? 0) > 0;
}

async function assertMember(roomId: string, userId: string, db?: Sql): Promise<{ kind: "dm" | "group" }> {
  const sql = db ?? await getSql();
  const rows = await sql<{ kind: string }>`
    select r.kind
    from rooms r
    join room_members m on m.room_id = r.id and m.user_id = ${userId}
    where r.id = ${roomId}
  `;
  const kind = rows[0]?.kind;
  if (kind !== "dm" && kind !== "group") throw new Error("Переписка не найдена");
  return { kind };
}

async function assertWritableRoom(sql: Sql, roomId: string, userId: string) {
  const room = await assertMember(roomId, userId, sql);
  if (room.kind !== "dm") return room;
  const peers = await sql<{ user_id: string }>`
    select user_id from room_members where room_id = ${roomId} and user_id <> ${userId}
  `;
  const peer = peers[0]?.user_id;
  if (!peer) {
    if (await isSelfRoom(sql, roomId, userId)) return room;
    throw new Error("Этот диалог доступен только друзьям");
  }
  await lockCirclePair(sql, userId, peer);
  if (!(await isFriend(sql, userId, peer))) throw new Error("Этот диалог доступен только друзьям");
  return room;
}

/** The other person of a private chat, if this one may write to them now. Calls follow the rules of messages. */
export const assertCallableRoom = createServerOnlyFn(async (roomId: string, userId: string): Promise<string> => withTransaction(async (sql) => {
  const room = await assertWritableRoom(sql, roomId, userId);
  const [peer] = await sql<{ user_id: string }>`select user_id from room_members where room_id = ${roomId} and user_id <> ${userId}`;
  if (room.kind !== "dm" || !peer) throw new Error("Позвонить можно другу в личном диалоге");
  const official = await sql`select 1 from circle_agent where user_id = ${peer.user_id}`;
  if (official.length) throw new Error("Этому аккаунту нельзя позвонить");
  return peer.user_id;
}));

async function lockWritableRoom(sql: Sql, roomId: string, userId: string) {
  // Group membership changes also lock the room row. Recheck after waiting for
  // any in-flight removal, before touching the message or foreign keys.
  await sql`select id from rooms where id = ${roomId} for update`;
  await assertMember(roomId, userId, sql);
}

export const findPeople = createServerOnlyFn(async (userId: string, data: string): Promise<FoundPerson[]> => {
  try {
    await assertActive(userId);
    const sql = await getSql();
    const like = peopleLike(data);
    const rows = await sql<Person>`
      select u.id, coalesce(u.name, 'Участник') as name, u.image, h.handle
      from "user" u
      left join user_handles h on h.user_id = u.id
      where u.id <> ${userId}
        and not circle_has_block(${userId}, u.id)
        and (u.name ilike ${like} or u.email ilike ${like} or h.handle ilike ${like})
        and not exists (select 1 from members m where m.user_id = u.id and m.banned_at is not null)
      order by (h.handle = ${data.toLowerCase()}) desc nulls last, u.name asc, u.id
      limit 8
    `;
    const links = await sql<{ from_id: string; to_id: string; status: string }>`
      select from_id, to_id, status from friend_links
      where from_id = ${userId} or to_id = ${userId}
      limit 400
    `;
    return rows.map((row) => {
      const link = links.find(
        (item) =>
          (item.from_id === userId && item.to_id === row.id) ||
          (item.to_id === userId && item.from_id === row.id),
      );
      let relation: FoundPerson["relation"] = "none";
      if (link?.status === "accepted") relation = "friend";
      else if (link?.status === "pending" && link.from_id === userId) relation = "pending-out";
      else if (link?.status === "pending") relation = "pending-in";
      return { id: row.id, name: row.name, image: row.image, handle: row.handle, relation };
    });
  } catch (err) {
    fail(err);
  }
});

export const searchPeople = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const raw =
      typeof input === "string"
        ? input
        : input && typeof input === "object" && typeof (input as { q?: unknown }).q === "string"
          ? (input as { q: string }).q
          : "";
    const q = peopleQuery(raw);
    if (q.length < 2) throw new Error("Напишите хотя бы 2 символа");
    return q;
  })
  .handler(({ context, data }) => findPeople(context.userId, data));

export const friendsList = createServerOnlyFn(async (userId: string): Promise<Person[]> => {
  try {
    await assertActive(userId);
    const sql = await getSql();
    const rows = await sql<{ id: string; name: string; image: string | null; handle: string | null }>`
      select distinct u.id, coalesce(u.name, 'Участник') as name, u.image, h.handle
      from friend_links f
      join "user" u on u.id = case when f.from_id = ${userId} then f.to_id else f.from_id end
      left join user_handles h on h.user_id = u.id
      where f.status = 'accepted' and (f.from_id = ${userId} or f.to_id = ${userId})
        and not circle_has_block(f.from_id, f.to_id)
      order by name asc
      limit 200
    `;
    return rows;
  } catch (err) {
    fail(err);
  }
});

export const listFriends = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(({ context }) => friendsList(context.userId));

export const requestsList = createServerOnlyFn(async (userId: string): Promise<Person[]> => {
  try {
    await assertActive(userId);
    const sql = await getSql();
    return await sql<{ id: string; name: string; image: string | null }>`
      select u.id, coalesce(u.name, 'Участник') as name, u.image
      from friend_links f
      join "user" u on u.id = f.from_id
      where f.to_id = ${userId} and f.status = 'pending'
        and not circle_has_block(f.from_id, f.to_id)
      order by f.created_at desc
      limit 40
    `;
  } catch (err) {
    fail(err);
  }
});

export const listRequests = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(({ context }) => requestsList(context.userId));

export const askFriend = createServerOnlyFn(async (userId: string, data: string) => {
  try {
    await assertActive(userId);
    if (data === userId) throw new Error("Себе заявку слать не нужно");
    const created = await withTransaction(async (sql) => {
      await lockCirclePair(sql, userId, data);
      const peer = await sql<{ id: string }>`
        select u.id from "user" u
        where u.id = ${data}
          and not circle_has_block(${userId}, u.id)
          and not exists (select 1 from members m where m.user_id = u.id and m.banned_at is not null)
      `;
      if (!peer.length) throw new Error("Участник не найден");
      const links = await sql<{ from_id: string; status: string }>`
        select from_id, status from friend_links
        where (from_id = ${userId} and to_id = ${data})
           or (from_id = ${data} and to_id = ${userId})
      `;
      if (links.some((row) => row.status === "accepted")) return false;
      if (links.some((row) => row.from_id === data)) {
        await sql`
          update friend_links set status = 'accepted'
          where from_id = ${data} and to_id = ${userId}
        `;
        return false;
      }
      if (links.length) return false;
      await sql`
        insert into friend_links (from_id, to_id, status)
        values (${userId}, ${data}, 'pending')
      `;
      return true;
    });
    if (created) {
      const to = data;
      const from = userId;
      void import("@/lib/social/telegram.server")
        .then(async ({ notifyUser, senderName }) => {
          const name = await senderName(from);
          await notifyUser(to, `${name} хочет добавить вас в друзья.`);
        })
        .catch(() => undefined);
      void import("@/lib/social/push.server")
        .then(async (mod) => {
          const { senderName } = await import("@/lib/social/telegram.server");
          const name = await senderName(from);
          await mod.pushNotice(to, "messages", {
            id: `invite:${from}`,
            title: "Запрос в друзья",
            body: `${name} хочет добавить вас в друзья`,
            url: "/c/messages",
          });
        })
        .catch(() => undefined);
    }
    return { ok: true as const };
  } catch (err) {
    fail(err);
  }
});

export const requestFriend = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => asId(input))
  .handler(({ context, data }) => askFriend(context.userId, data));

export const answerFriend = createServerOnlyFn(async (userId: string, data: { id: string; accept: boolean }) => {
  try {
    await assertActive(userId);
    await withTransaction(async (sql) => {
      await lockCirclePair(sql, userId, data.id);
      if (!data.accept) {
        await sql`
          delete from friend_links
          where from_id = ${data.id} and to_id = ${userId} and status = 'pending'
        `;
        return;
      }
      const updated = await sql<{ from_id: string }>`
        update friend_links set status = 'accepted'
        where from_id = ${data.id} and to_id = ${userId} and status = 'pending'
          and not circle_has_block(${data.id}, ${userId})
        returning from_id
      `;
      if (!updated.length) throw new Error("Заявка не найдена");
    });
    if (!data.accept) return { ok: true as const };
    void grantAchievement(userId, "friend");
    void grantAchievement(data.id, "friend");
    const requester = data.id;
    const from = userId;
    void import("@/lib/social/telegram.server")
      .then(async ({ notifyUser, senderName }) => {
        const name = await senderName(from);
        await notifyUser(requester, `Вас добавили в друзья: ${name}.`);
        const { pushNotice } = await import("@/lib/social/push.server");
        await pushNotice(requester, "messages", { id: `friend:${from}`, title: name || "VVVion", body: "Теперь вы друзья. Напишите первым!", url: "/c/messages" });
      })
      .catch(() => undefined);
    return { ok: true as const };
  } catch (err) {
    fail(err);
  }
});

export const respondFriend = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!input || typeof input !== "object") throw new Error("Заявка не найдена");
    const raw = input as { id?: unknown; accept?: unknown };
    return { id: asId(raw.id, "Заявка не найдена"), accept: raw.accept === true };
  })
  .handler(({ context, data }) => answerFriend(context.userId, data));

export const unreadCount = createServerOnlyFn(async (userId: string): Promise<{ n: number }> => {
  try {
    await assertActive(userId);
    const sql = await getSql();
    const rows = await sql<{ n: number }>`
      select count(*) as n
      from room_messages msg
      join room_members me on me.room_id = msg.room_id and me.user_id = ${userId}
      where msg.user_id <> ${userId}
        and msg.created_at > me.last_read_at
        and not exists (select 1 from circle_hidden_messages h where h.user_id = ${userId} and h.message_id = msg.id)
    `;
    return { n: Number(rows[0]?.n ?? 0) };
  } catch (err) {
    // A failed poll is not evidence that unread messages were cleared.
    fail(err);
  }
});

export const countUnread = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(({ context }) => unreadCount(context.userId));

export const roomsOf = createServerOnlyFn(async (userId: string): Promise<RoomSummary[]> => {
  try {
    await assertActive(userId);
    const sql = await getSql();
    // An open messenger asks for this list every few seconds: that is what "online" means.
    void sql`
      insert into circle_presence (user_id, seen_at) values (${userId}, now())
      on conflict (user_id) do update set seen_at = now() where circle_presence.seen_at < now() - interval '10 seconds'
    `.catch(() => undefined);
    const rows = await sql<{
      id: string;
      kind: string;
      title: string | null;
      last_id: string | null;
      preview: string | null;
      at: string | null;
      unread: number;
      peer: string | null;
      peer_image: string | null;
      peer_id: string | null;
      saved: boolean | null;
      mine: boolean | null;
      file_name: string | null;
      file_mime: string | null;
      files: boolean;
      online: boolean;
      pinned: boolean;
      muted: boolean;
      marked: boolean;
    }>`
      select r.id,
             r.kind,
             r.title,
             r.updated_at::text as at,
             r.dm_key = ${selfKey(userId)} as saved, me.pinned_at is not null as pinned, me.muted, me.unread_mark as marked,
             last.id as last_id, last.body as preview, last.user_id = ${userId} as mine, last.file_name, last.file_mime,
             exists (select 1 from room_files f where f.room_id = r.id) as files,
             exists (
               select 1 from room_members rm join circle_presence p on p.user_id = rm.user_id
               where r.kind = 'dm' and rm.room_id = r.id and rm.user_id <> ${userId}
                 and p.seen_at > now() - interval '45 seconds' and not circle_has_block(${userId}, rm.user_id)
             ) as online,
             (
               select count(*)
               from room_messages msg
               where msg.room_id = r.id
                 and msg.user_id <> ${userId}
                 and msg.created_at > me.last_read_at
                 and not exists (select 1 from circle_hidden_messages h where h.user_id = ${userId} and h.message_id = msg.id)
             ) as unread,
             (
               select coalesce(u.name, 'Участник')
               from room_members rm
               join "user" u on u.id = rm.user_id
               where rm.room_id = r.id and rm.user_id <> ${userId}
               limit 1
             ) as peer,
             (
               select u.image
               from room_members rm
               join "user" u on u.id = rm.user_id
               where rm.room_id = r.id and rm.user_id <> ${userId}
               limit 1
             ) as peer_image,
             (
               select rm.user_id
               from room_members rm
               where rm.room_id = r.id and rm.user_id <> ${userId}
               limit 1
             ) as peer_id
      from rooms r
      join room_members me on me.room_id = r.id and me.user_id = ${userId}
      left join lateral (
        select msg.id, msg.body, msg.user_id, f.name as file_name, f.mime as file_mime
        from room_messages msg
        left join lateral (select name, mime from room_files where message_id = msg.id order by created_at, id limit 1) f on true
        where msg.room_id = r.id
          and not exists (select 1 from circle_hidden_messages h where h.user_id = ${userId} and h.message_id = msg.id)
        order by msg.created_at desc, msg.id desc
        limit 1
      ) last on true
      where (r.kind <> 'dm' or not exists (
        select 1 from room_members rm join circle_agent a on a.user_id = rm.user_id where rm.room_id = r.id
      )) and (me.hidden_at is null or exists (select 1 from room_messages msg where msg.room_id = r.id and msg.created_at > me.hidden_at))
      order by me.pinned_at desc nulls last, r.updated_at desc
      limit 80
    `;
    const { openRows } = await import("@/lib/seal/seal.server");
    await openRows(rows, [{ key: "preview", id: (row) => row.last_id }]);
    return rows.map((row) => ({
      id: row.id,
      kind: row.kind === "group" ? "group" : "dm",
      title: row.saved ? "Избранное" : row.kind === "group" ? row.title || "Группа" : row.peer || "Диалог",
      preview: row.preview || !row.file_name ? previewLine(row.preview) : fileLine(row.file_name, row.file_mime ?? ""),
      at: row.at || "",
      unread: Math.max(Number(row.unread ?? 0), row.marked ? 1 : 0),
      image: row.kind === "group" ? null : row.peer_image,
      peerId: row.kind === "group" ? null : row.peer_id,
      online: row.online === true,
      mine: row.mine === true,
      files: row.files === true,
      saved: row.saved === true,
      pinned: row.pinned === true,
      muted: row.muted === true,
    }));
  } catch (err) {
    fail(err);
  }
});

export const listRooms = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(({ context }) => roomsOf(context.userId));

/** For a trusted server caller with a transaction and the pair lock held.
 * Return null for a non-friend; all callers share room identity and membership repair. */
export async function openCircleDmLocked(sql: Sql, from: string, to: string): Promise<{ id: string } | null> {
  if (from === to || !(await isFriend(sql, from, to))) return null;
  const key = [from, to].sort().join("|");
  const proposed = crypto.randomUUID();
  const inserted = await sql<{ id: string }>`
    insert into rooms (id, kind, dm_key, created_by)
    values (${proposed}, 'dm', ${key}, ${from})
    on conflict (dm_key) do nothing
    returning id
  `;
  // Read in a separate statement, so READ COMMITTED sees a concurrent winner.
  const existing = inserted.length ? inserted : await sql<{ id: string }>`
    select id from rooms where dm_key = ${key} for update
  `;
  const id = existing[0]?.id;
  if (!id) throw new Error("Переписка не найдена");
  // Repair pre-transaction rooms whose membership insert was interrupted.
  await sql`
    insert into room_members (room_id, user_id)
    values (${id}, ${from}), (${id}, ${to})
    on conflict do nothing
  `;
  return { id };
}

export const dmWith = createServerOnlyFn(async (userId: string, data: string): Promise<{ id: string }> => {
  try {
    await assertActive(userId);
    if (data === userId) return await withTransaction((sql) => openSelfRoom(sql, userId));
    return await withTransaction(async (sql) => {
      await lockCirclePair(sql, userId, data);
      const room = await openCircleDmLocked(sql, userId, data);
      if (!room) throw new Error("Сначала добавьте человека в друзья");
      // A chat that was removed from the list and is opened again.
      await sql`update room_members set hidden_at = null where room_id = ${room.id} and user_id = ${userId} and hidden_at is not null`;
      return room;
    });
  } catch (err) {
    fail(err);
  }
});

export const openDm = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => asId(input))
  .handler(({ context, data }) => dmWith(context.userId, data));

export const makeGroup = createServerOnlyFn(async (userId: string, data: { title: string; members: string[] }): Promise<{ id: string }> => {
  try {
    await assertActive(userId);
    const friends = await friendsOf(userId);
    if (data.members.some((id) => id === userId || !friends.has(id))) {
      throw new Error("В группу можно звать только друзей");
    }
    const id = crypto.randomUUID();
    await withTransaction(async (sql) => {
      await sql`
        insert into rooms (id, kind, title, created_by)
        values (${id}, 'group', ${data.title}, ${userId})
      `;
      await sql`insert into room_members (room_id, user_id) values (${id}, ${userId})`;
      for (const member of data.members) {
        await sql`insert into room_members (room_id, user_id) values (${id}, ${member})`;
      }
    });
    return { id };
  } catch (err) {
    fail(err);
  }
});

export const createGroup = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!input || typeof input !== "object") throw new Error("Назовите группу");
    const raw = input as { title?: unknown; members?: unknown };
    const title = typeof raw.title === "string" ? raw.title.trim().slice(0, 48) : "";
    if (title.length < 1) throw new Error("Назовите группу");
    if (!Array.isArray(raw.members) || raw.members.length < 1 || raw.members.length > 11) {
      throw new Error("В группе от 1 до 11 друзей");
    }
    const members = [...new Set(raw.members.map((item) => asId(item)))];
    return { title, members };
  })
  .handler(({ context, data }) => makeGroup(context.userId, data));

export const leaveGroup = createServerOnlyFn(async (userId: string, data: string) => {
  try {
    await assertActive(userId);
    const { leaveCircleGroup } = await import("./circle-management.server");
    await leaveCircleGroup(data, userId);
    return { ok: true as const };
  } catch (err) {
    fail(err);
  }
});

export const leaveRoom = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => asId(input, "Переписка не найдена"))
  .handler(({ context, data }) => leaveGroup(context.userId, data));

export type RoomHistoryCursor = { id: string; createdAt: string };
const ROOM_PAGE_SIZE = 120;

async function loadRoomPage(roomId: string, userId: string, before?: RoomHistoryCursor) {
  await assertActive(userId);
  await assertMember(roomId, userId);
  const sql = await getSql();
  const { ensureMessageLikes } = await import("@/lib/social/message-likes.server");
  await ensureMessageLikes();
  const rows = await sql.query<{
    id: string;
    user_id: string;
    name: string;
    image: string | null;
    body: string;
    created_at: string;
    reader_count: number;
    edited_at: string | null;
    reply_id: string | null;
    reply_body: string | null;
    suffix: string | null;
    reply_name: string | null;
    read_by: number;
  }>(`
    with page as (
      select m.* from room_messages m
      where m.room_id = $1
        and not exists (select 1 from circle_hidden_messages h where h.user_id = $2 and h.message_id = m.id)
        and ($3::timestamptz is null or (m.created_at, m.id) < ($3::timestamptz, $4::text))
      order by m.created_at desc, m.id desc
      limit $5
    ), peers as (
      select last_read_at from room_members where room_id = $1 and user_id <> $2
    )
    select m.id, m.user_id, coalesce(u.name, 'Участник') as name, u.image, m.body,
           m.created_at::text as created_at, m.edited_at::text as edited_at,
           (select ref.suffix from circle_story_reply_refs ref where ref.message_id = m.id and m.refs is not null) as suffix,
           quoted.id as reply_id, case when quoted.refs is null then left(quoted.body, 240) else quoted.body end as reply_body, coalesce(qu.name, 'Участник') as reply_name,
           (select count(*)::int from peers) as reader_count,
           (select count(*)::int from peers where last_read_at >= m.created_at) as read_by
    from page m
    left join "user" u on u.id = m.user_id
    left join room_messages quoted on quoted.id = m.reply_to_id and quoted.room_id = m.room_id
      and not exists (select 1 from circle_hidden_messages h where h.user_id = $2 and h.message_id = quoted.id)
    left join "user" qu on qu.id = quoted.user_id
    order by m.created_at desc, m.id desc
  `, [roomId, userId, before?.createdAt ?? null, before?.id ?? null, ROOM_PAGE_SIZE + 1]);
  const { openRows } = await import("@/lib/seal/seal.server");
  await openRows(rows, [{ key: "body", id: (row) => row.id }, { key: "reply_body", id: (row) => row.reply_id }]);
  const newest = rows[0];
  const page = rows.slice(0, ROOM_PAGE_SIZE);
  const ids = page.map((row) => row.id);
  const files = ids.length ? await sql<{
    id: string;
    message_id: string;
    name: string;
    mime: string;
    size: number;
    blob: boolean | string | number | null;
  }>`
    select id, message_id, name, mime, size, (blob_path is not null) as blob
    from room_files
    where room_id = ${roomId} and message_id = any(${ids}::text[])
    order by created_at asc, id asc
  ` : [];
  const likes = ids.length ? await sql<{ message_id: string; n: number; mine: boolean }>`
    select l.message_id, count(*)::int as n, bool_or(l.user_id = ${userId}) as mine
    from room_message_likes l
    where l.message_id = any(${ids}::text[])
    group by l.message_id
  ` : [];
  const emoji = ids.length ? await sql<CircleReactionCount & { message_id: string }>`
    select message_id, reaction, count(*)::int as count, bool_or(user_id = ${userId}) as mine
    from circle_message_reactions where message_id = any(${ids}::text[]) group by message_id, reaction
  ` : [];
  const emojiByMessage = new Map<string, CircleReactionCount[]>();
  for (const { message_id, ...reaction } of emoji) {
    const list = emojiByMessage.get(message_id) ?? [];
    list.push(reaction);
    emojiByMessage.set(message_id, list);
  }
  const byMessage = new Map<string, FileMeta[]>();
  for (const file of files) {
    const list = byMessage.get(file.message_id) ?? [];
    list.push({
      id: file.id,
      name: file.name,
      mime: file.mime,
      size: Number(file.size),
      blob: file.blob === true || file.blob === 1 || file.blob === "t" || file.blob === "true",
    });
    byMessage.set(file.message_id, list);
  }
  const reactions = new Map(likes.map((r) => [r.message_id, r]));
  // Mark only what was included in the latest page. A concurrent incoming
  // message beyond that snapshot remains unread, and older pages never advance it.
  if (!before && newest) {
    const [read] = await sql`
      update room_members set last_read_at = greatest(last_read_at, ${newest.created_at}::timestamptz), unread_mark = false
      where room_id = ${roomId} and user_id = ${userId}
        and (last_read_at < ${newest.created_at}::timestamptz or unread_mark)
      returning room_id
    `;
    // Only words of others leave a notification behind.
    if (read && newest.user_id !== userId) void import("@/lib/social/push.server").then((mod) => mod.pushRead(userId, roomId)).catch(() => undefined);
  }
  const messages: RoomMessage[] = page.reverse().map((row) => {
    const mine = row.user_id === userId;
    return {
      id: row.id,
      userId: row.user_id,
      name: row.name,
      image: row.image,
      // A sealed reply to a story keeps its link apart, so that it leaves with the story.
      body: row.suffix ? row.body + row.suffix : row.body,
      mine,
      read: mine && row.reader_count > 0 && row.read_by === row.reader_count,
      ...(mine ? { readBy: row.read_by, readerCount: row.reader_count } : {}),
      createdAt: row.created_at,
      ...(row.edited_at ? { editedAt: row.edited_at } : {}),
      ...(row.reply_id ? { replyTo: { id: row.reply_id, body: (row.reply_body ?? "").slice(0, 240), name: row.reply_name ?? "Участник" } } : {}),
      likes: reactions.get(row.id)?.n ?? 0,
      liked: reactions.get(row.id)?.mine ?? false,
      reactions: emojiByMessage.get(row.id) ?? [],
      files: byMessage.get(row.id) ?? [],
    };
  });
  return { rows: messages, hasMore: rows.length > ROOM_PAGE_SIZE };
}

/** One page of a room for the mobile API. Reading the newest page marks it as read, like on the site. */
export const roomPageOf = createServerOnlyFn((userId: string, roomId: string, before?: RoomHistoryCursor) => loadRoomPage(roomId, userId, before));

export const listRoomMessages = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => asId(input, "Переписка не найдена"))
  .handler(async ({ context, data }): Promise<RoomMessage[]> => {
    try {
      return (await loadRoomPage(data, context.userId)).rows;
    } catch (err) {
      fail(err);
    }
  });

export const listRoomHistory = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const raw = input as { roomId?: unknown; before?: { id?: unknown; createdAt?: unknown } } | null;
    const roomId = asId(raw?.roomId, "Переписка не найдена");
    const id = asId(raw?.before?.id, "История переписки не найдена");
    const createdAt = raw?.before?.createdAt;
    // Preserve Postgres microseconds rather than round-tripping through Date.
    if (typeof createdAt !== "string"
      || !/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}(?::?\d{2})?)$/.test(createdAt)
      || !Number.isFinite(Date.parse(createdAt))) {
      throw new Error("История переписки не найдена");
    }
    return { roomId, before: { id, createdAt } };
  })
  .handler(async ({ context, data }): Promise<{ rows: RoomMessage[]; hasMore: boolean }> => {
    try {
      return await loadRoomPage(data.roomId, context.userId, data.before);
    } catch (err) {
      fail(err);
    }
  });

/**
 * Fingerprint of everything listRoomMessages() would show for a room (messages, files, the
 * other members' read marks, likes, sender names/avatars). The open room polls this every
 * 3 s and downloads the 120-message list only when it changed.
 */
export const stampOf = createServerOnlyFn(async (userId: string, data: string): Promise<{ stamp: string }> => {
  try {
    await assertActive(userId);
    await assertMember(data, userId);
    const sql = await getSql();
    const { ensureMessageLikes } = await import("@/lib/social/message-likes.server");
    await ensureMessageLikes();
    const rows = await sql<{ stamp: string }>`
      select concat_ws('|',
        (select updated_at::text from rooms where id = ${data}),
        (select reaction_version::text from rooms where id = ${data}),
        (select count(*) from room_messages msg where msg.room_id = ${data}
           and not exists (select 1 from circle_hidden_messages h where h.user_id = ${userId} and h.message_id = msg.id)),
        (select coalesce(max(created_at)::text, '') from room_messages where room_id = ${data}),
        (select count(*) from room_files where room_id = ${data}),
        (select coalesce(string_agg(last_read_at::text, ',' order by user_id), '')
           from room_members where room_id = ${data} and user_id <> ${userId}),
        (select count(*) from room_message_likes l join room_messages m on m.id = l.message_id where m.room_id = ${data}),
        (select coalesce(md5(string_agg(coalesce(u.name, '') || coalesce(u.image, ''), ',' order by u.id)), '')
           from "user" u where u.id in (select user_id from room_messages where room_id = ${data}))
      ) as stamp
    `;
    return { stamp: rows[0]?.stamp ?? "" };
  } catch (err) {
    fail(err);
  }
});

export const roomStamp = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => asId(input, "Переписка не найдена"))
  .handler(({ context, data }) => stampOf(context.userId, data));

type OutFile = { name: string; mime: string; data: string };

/** Call only after commit. Both normal messages and story replies use the same notification rules. */
export function notifyCircleMessage(notificationsSql: Sql, roomId: string, from: string, body: string, kind: "dm" | "group", attached: boolean, quiet = false) {
  if (!quiet) void import("@/lib/social/push.server")
    .then((mod) => mod.pushRoomMessage(roomId, from, body, attached))
    .catch(() => undefined);
  void import("@/lib/social/telegram.server")
    .then(async ({ notifyUser, senderName }) => {
      const members = await notificationsSql<{ user_id: string }>`
        select user_id from room_members where room_id = ${roomId} and user_id <> ${from}
      `;
      if (!members.length) return;
      const name = await senderName(from);
      const parts = splitChat(body);
      const preview = stickerCode(body) ? "Стикер" : [cardWords(parts), parts.text].filter(Boolean).join(". ") || (attached ? "Вложение" : "Сообщение");
      const text = kind === "group" ? `${name} в группе:\n${preview}` : `Сообщение от ${name}:\n${preview}`;
      await Promise.all(members.map((member) => notifyUser(member.user_id, text)));
    })
    .catch(() => undefined);
  void grantAchievement(from, "hello");
  void notificationsSql<{ n: number }>`select count(*)::int as n from room_messages where user_id = ${from}`
    .then((rows) => (Number(rows[0]?.n ?? 0) >= 10 ? grantAchievement(from, "writer") : undefined))
    .catch(() => undefined);
}

/** `later`: a message written before for this moment, with files already on the server. Its row goes away together with the birth of the message. */
type OutMessage = { roomId: string; body: string; files: OutFile[]; replyToId: string | null; later?: { id: string; uploads: string[] }; /** The person already gets a notification about the same thing. */ quiet?: boolean };
/** Whether this person may write here now, without writing anything. */
export const assertRoomWriter = createServerOnlyFn(async (userId: string, roomId: string): Promise<void> => {
  await withTransaction((sql) => assertWritableRoom(sql, roomId, userId));
});

/** One way into a room for the site and for a reply typed in a phone notification. The caller has checked who is asking. */
export const deliverRoomMessage = createServerOnlyFn(async (from: string, data: OutMessage): Promise<{ id: string; createdAt: string }> => {
  try {
    await assertActive(from);
    const roomId = data.roomId;
    const body = data.body;
    const prepared = data.files.map((file) => ({
      name: file.name,
      ...decodeFile(file.data, file.mime),
      mime: file.mime,
    }));
    const notificationsSql = await getSql();
    const { roomScope, sealerFor } = await import("@/lib/seal/seal.server");
    await assertMember(roomId, from);
    const seal = await sealerFor(roomScope(roomId));
    const uploads = data.later?.uploads ?? [];
    const sent = await withTransaction(async (sql) => {
      const room = await assertWritableRoom(sql, roomId, from);
      await lockCircleSend(sql, from, { files: prepared.length + uploads.length });
      await lockWritableRoom(sql, roomId, from);
      if (data.replyToId) {
        const quote = await sql<{ id: string }>`
          select m.id from room_messages m
          where m.id = ${data.replyToId} and m.room_id = ${roomId}
            and not exists (select 1 from circle_hidden_messages h where h.user_id = ${from} and h.message_id = m.id)
          for key share of m
        `;
        if (!quote.length) throw new Error("Сообщение для ответа не найдено");
      }
      if (data.later && !(await sql`delete from scheduled_messages where id = ${data.later.id} and user_id = ${from} returning id`).length) throw new Error("Сообщение уже отправлено или удалено");
      const id = data.later?.id ?? crypto.randomUUID();
      const kept = seal.text(id, body);
      const created = await sql<{ created_at: string }>`
        insert into room_messages (id, room_id, user_id, body, refs, reply_to_id, created_at)
        values (${id}, ${roomId}, ${from}, ${kept.body}, ${kept.refs}::text[], ${data.replyToId}, clock_timestamp())
        returning created_at::text as created_at
      `;
      for (const file of prepared) {
        const fileId = crypto.randomUUID();
        await sql`
          insert into room_files (id, room_id, message_id, user_id, name, mime, size, data)
          values (${fileId}, ${roomId}, ${id}, ${from}, ${file.name}, ${file.mime}, ${file.size}, ${seal.piece(fileId, "whole", file.b64)})
        `;
      }
      if (uploads.length) await (await import("./circle-files")).placeUploads(sql, from, roomId, id, uploads);
      await sql`update rooms set updated_at = greatest(updated_at, ${created[0].created_at}::timestamptz) where id = ${roomId}`;
      return { id, createdAt: created[0].created_at, kind: room.kind };
    });
    notifyCircleMessage(notificationsSql, roomId, from, body, sent.kind, prepared.length + uploads.length > 0, data.quiet);
    return { id: sent.id, createdAt: sent.createdAt };
  } catch (err) {
    fail(err);
  }
});

export const sendRoomMessage = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!input || typeof input !== "object") throw new Error("Напишите сообщение");
    const raw = input as { roomId?: unknown; body?: unknown; files?: unknown; replyToId?: unknown };
    const roomId = asId(raw.roomId, "Переписка не найдена");
    const body = typeof raw.body === "string" ? raw.body.trim().slice(0, 4000) : "";
    const filesIn = Array.isArray(raw.files) ? raw.files.slice(0, 3) : [];
    const files: OutFile[] = filesIn.map((item) => {
      if (!item || typeof item !== "object") throw new Error("Файл не удалось прочитать");
      const file = item as { name?: unknown; mime?: unknown; data?: unknown };
      const mime = typeof file.mime === "string" ? file.mime : "";
      const data = typeof file.data === "string" ? file.data : "";
      const name = cleanName(typeof file.name === "string" ? file.name : "файл");
      if (!data) throw new Error("Файл не удалось прочитать");
      return { name, mime, data };
    });
    if (!body && files.length === 0) throw new Error("Напишите сообщение или приложите файл");
    const replyToId = raw.replyToId == null ? null : asId(raw.replyToId, "Сообщение для ответа не найдено");
    return { roomId, body, files, replyToId };
  })
  .handler(async ({ context, data }): Promise<{ id: string; createdAt: string }> => deliverRoomMessage(context.userId, data));

export const deliverFromPlace = createServerOnlyFn(async (userId: string, data: { roomId: string; source: "book" | "video" | "disk" | "post" | "mega"; id: string }): Promise<{ id: string; createdAt: string }> => {
  await assertActive(userId);
  await assertMember(data.roomId, userId);
  const sql = await getSql();
  let body = "";
  let file: { name: string; mime: string; size: number; data: string } | null = null;
  const markId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (data.source === "book") {
    if (!markId.test(data.id)) throw new Error("Книга не найдена");
    const rows = await sql<{ id: string }>`select id from shelf_books where id = ${data.id} limit 1`;
    if (!rows[0]) throw new Error("Книга не найдена");
    body = bookMark(data.id);
  } else if (data.source === "video") {
    if (!markId.test(data.id)) throw new Error("Видео не найдено");
    const rows = await sql<{ title: string }>`select title from screen_videos where id = ${data.id} limit 1`;
    if (!rows[0]) throw new Error("Видео не найдено");
    body = screenMark(data.id);
  } else if (data.source === "post") {
    if (!markId.test(data.id)) throw new Error("Запись не найдена");
    const rows = await sql<{ id: string }>`select id from posts where id = ${data.id} and hidden_at is null limit 1`;
    if (!rows[0]) throw new Error("Запись не найдена");
    body = postMark(data.id);
  } else if (data.source === "mega") {
    if (!markId.test(data.id)) throw new Error("Файл не найден на Мегадиске");
    const rows = await sql<{ id: string }>`
      select id from mega_entries
      where id = ${data.id} and user_id = ${userId} and kind = 'file' and status = 'ok'
      limit 1
    `;
    if (!rows[0]) throw new Error("Файл не найден на Мегадиске");
    body = megaMark(data.id);
  } else {
    const rows = await sql<{ name: string; mime: string; bytes: number; data: string }>`
      select name, mime, bytes, data from disk_files where id = ${data.id} and user_id = ${userId} limit 1
    `;
    const row = rows[0];
    if (!row?.data) throw new Error("Файл не найден на диске");
    file = { name: row.name, mime: row.mime, size: Number(row.bytes), data: row.data };
    body = "";
  }
  const { roomScope, sealerFor } = await import("@/lib/seal/seal.server");
  const seal = await sealerFor(roomScope(data.roomId));
  const sent = await withTransaction(async (tx) => {
    await assertWritableRoom(tx, data.roomId, userId);
    await lockCircleSend(tx, userId, { files: file ? 1 : 0 });
    await lockWritableRoom(tx, data.roomId, userId);
    const id = crypto.randomUUID();
    const kept = seal.text(id, body);
    const created = await tx<{ created_at: string }>`
      insert into room_messages (id, room_id, user_id, body, refs, created_at)
      values (${id}, ${data.roomId}, ${userId}, ${kept.body}, ${kept.refs}::text[], clock_timestamp())
      returning created_at::text as created_at
    `;
    if (file) {
      const fileId = crypto.randomUUID();
      await tx`
        insert into room_files (id, room_id, message_id, user_id, name, mime, size, data)
        values (${fileId}, ${data.roomId}, ${id}, ${userId}, ${file.name}, ${file.mime}, ${file.size}, ${seal.piece(fileId, "whole", file.data)})
      `;
    }
    await tx`update rooms set updated_at = greatest(updated_at, ${created[0].created_at}::timestamptz) where id = ${data.roomId}`;
    return { id, createdAt: created[0].created_at };
  });
  if (file) void grantAchievement(userId, "file");
  void import("@/lib/social/push.server")
    .then((mod) => mod.pushRoomMessage(data.roomId, userId, file?.mime.startsWith("image/") ? "Фото" : body, Boolean(file)))
    .catch(() => undefined);
  void grantAchievement(userId, "hello");
  return sent;
});

export const sendFromPlace = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!input || typeof input !== "object") throw new Error("Нечего отправить");
    const raw = input as { roomId?: unknown; source?: unknown; id?: unknown };
    const roomId = asId(raw.roomId, "Переписка не найдена");
    const source =
      raw.source === "book" || raw.source === "video" || raw.source === "disk" || raw.source === "post" || raw.source === "mega"
        ? raw.source
        : "";
    const id = typeof raw.id === "string" ? raw.id.trim() : "";
    if (!source || !id || id.length > 80) throw new Error("Нечего отправить");
    return { roomId, source, id } as const;
  })
  .handler(({ context, data }) => deliverFromPlace(context.userId, data));

export const readRoomFile = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => asId(input, "Файл не найден"))
  .handler(async ({ context, data }): Promise<{ name: string; mime: string; data: string }> => {
    try {
      await assertActive(context.userId);
      const sql = await getSql();
      const rows = await sql<{ name: string; mime: string; data: string; room_id: string }>`
        select f.name, f.mime, f.data, f.room_id from room_files f where f.id = ${data}
          and not exists (select 1 from circle_hidden_messages h where h.user_id = ${context.userId} and h.message_id = f.message_id)
      `;
      const file = rows[0];
      if (!file) throw new Error("Файл не найден");
      await assertMember(file.room_id, context.userId);
      const { openPiece } = await import("@/lib/seal/seal.server");
      return { name: file.name, mime: file.mime, data: (await openPiece(data, "whole", file.data)).toString("base64") };
    } catch (err) {
      fail(err);
    }
  });

export const setRoomMessageLike=createServerFn({method:"POST"}).middleware([authMiddleware]).validator((input:unknown)=>{
 const r=input as {roomId?:unknown;messageId?:unknown;liked?:unknown}|null;
 if(!r||typeof r.liked!=="boolean")throw new Error("Реакция не найдена");
 return {roomId:asId(r.roomId),messageId:asId(r.messageId),liked:r.liked};
}).handler(async({context,data})=>{
 await assertActive(context.userId);
 const {ensureMessageLikes}=await import("@/lib/social/message-likes.server");await ensureMessageLikes();
 const {setCircleHeart}=await import("@/lib/social/circle-management.server");
 return setCircleHeart(context.userId,data);
});


export const setRoomReaction = createServerFn({ method: "POST" }).middleware([authMiddleware])
  .validator((input: unknown) => {
    const value = input as { roomId?: unknown; messageId?: unknown; reaction?: unknown; active?: unknown } | null;
    if (!value || typeof value.active !== "boolean") throw new Error("Реакция не найдена");
    return { roomId: asId(value.roomId), messageId: asId(value.messageId),
      reaction: parseCircleReaction(value.reaction), active: value.active };
  }).handler(async ({ context, data }) => {
    await assertActive(context.userId);
    const { setCircleReaction } = await import("./circle-management.server");
    return setCircleReaction(context.userId, data);
  });
