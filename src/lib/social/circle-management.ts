import { createServerFn } from "@tanstack/react-start";
import { getSql } from "@/lib/db";
import { authMiddleware } from "@/lib/auth/middleware";
import { assertActive } from "@/lib/social/access";
import type { Person } from "./messenger";

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object") throw new Error("Действие не найдено");
  return value as Record<string, unknown>;
}

function id(value: unknown): string {
  if (typeof value !== "string" || !value || value.length > 128 || /[\s"'<>]/.test(value)) {
    throw new Error("Объект не найден");
  }
  return value;
}

export const updateCircleContact = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const { action, personId } = record(input);
    if (action !== "remove" && action !== "block" && action !== "unblock") throw new Error("Действие не найдено");
    return { action, personId: id(personId) } as const;
  })
  .handler(async ({ context, data }) => {
    await assertActive(context.userId);
    const { changeCircleContact } = await import("./circle-management.server");
    await changeCircleContact(context.userId, data.personId, data.action);
    return { ok: true as const };
  });

export const listCircleBlocked = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<Person[]> => {
    await assertActive(context.userId);
    const sql = await getSql();
    return sql<Person>`
      select u.id, coalesce(u.name, 'Участник') as name, u.image, h.handle
      from circle_blocks b join "user" u on u.id = b.blocked_id
      left join user_handles h on h.user_id = u.id
      where b.blocker_id = ${context.userId}
      order by b.created_at desc, u.id limit 500
    `;
  });

export const changeCircleMessage = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const { action, roomId, messageId, body } = record(input);
    if (action !== "edit" && action !== "delete" && action !== "hide") throw new Error("Действие не найдено");
    const text = typeof body === "string" ? body.trim() : "";
    if (action === "edit" && (!text || text.length > 4000)) throw new Error("Введите текст до 4000 символов");
    return { roomId: id(roomId), messageId: id(messageId), action, body: text } as const;
  })
  .handler(async ({ context, data }) => {
    await assertActive(context.userId);
    const { changeRoomMessage } = await import("./circle-management.server");
    await changeRoomMessage(context.userId, data);
    return { ok: true as const };
  });

export const clearCircleHistory = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(id)
  .handler(async ({ context, data }) => {
    await assertActive(context.userId);
    const { hideCircleHistory } = await import("./circle-management.server");
    await hideCircleHistory(context.userId, data);
    return { ok: true as const };
  });

export const forwardCircleMessage = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const { roomId, messageId, toRoomId } = record(input);
    return { roomId: id(roomId), messageId: id(messageId), toRoomId: id(toRoomId) };
  })
  .handler(async ({ context, data }) => {
    await assertActive(context.userId);
    const { forwardRoomText } = await import("./circle-management.server");
    return forwardRoomText(context.userId, data.roomId, data.messageId, data.toRoomId);
  });

export const getCircleGroup = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(id)
  .handler(async ({ context, data }) => {
    await assertActive(context.userId);
    const sql = await getSql();
    const rows = await sql<Person & { title: string; ownerId: string }>`
      select u.id, coalesce(u.name, 'Участник') as name, u.image, h.handle, r.created_by as "ownerId",
        coalesce(r.title, 'Группа') as title
      from rooms r
      join room_members viewer on viewer.room_id = r.id and viewer.user_id = ${context.userId}
      join room_members m on m.room_id = r.id
      join "user" u on u.id = m.user_id
      left join user_handles h on h.user_id = u.id
      where r.id = ${data} and r.kind = 'group'
      order by (r.created_by = u.id) desc, m.joined_at, u.id
    `;
    const group = rows[0];
    if (!group) throw new Error("Группа не найдена");
    return { title: group.title, ownerId: group.ownerId, viewerId: context.userId,
      members: rows.map(({ id: personId, name, image, handle }) => ({ id: personId, name, image, handle })) };
  });

export const updateCircleGroup = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const { action, roomId, title, personId } = record(input);
    if (action === "rename") {
      const name = typeof title === "string" ? title.trim() : "";
      if (!name || name.length > 48) throw new Error("Название группы должно содержать от 1 до 48 символов");
      return { roomId: id(roomId), action, title: name } as const;
    }
    if (action !== "add" && action !== "remove" && action !== "transfer") throw new Error("Действие не найдено");
    return { roomId: id(roomId), action, personId: id(personId) } as const;
  })
  .handler(async ({ context, data }) => {
    await assertActive(context.userId);
    const { modifyCircleGroup } = await import("./circle-management.server");
    await modifyCircleGroup(context.userId, data.roomId, data);
    return { ok: true as const };
  });
