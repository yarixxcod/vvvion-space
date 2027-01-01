import { getSql, type Sql } from "@/lib/db";
import { askInput, deskId, filesInput, shelfInput } from "@/lib/social/circle-desk";
import { splitAiNote } from "@/lib/social/circle-desk-core";
import { cardWords, geoMark, geoPoint, payMark, personMark, splitChat } from "@/lib/screen/mark";
import { reasonOf } from "@/lib/social/support-core";
import { isSticker, stickerBody, stickerCode, stickerLabel, stickerUrl, STICKER_PACKS } from "@/lib/stickers";
import { parseCircleReaction } from "@/lib/social/circle-reactions";
import type { RoomMessage } from "@/lib/social/messenger";
import { MAX_STICKER_BYTES, type StickerPackView } from "@/lib/social/sticker-packs-core";
import { MobileFailure, mobileActor, mobileError, mobileErrorReply, mobileJson, mobileMutationAllowed, type MobileActor } from "./http.server";
import { assertActive } from "@/lib/social/access";

/** Messages written for people in Russian are safe to show; anything else stays on the server. */
export async function spoken<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof MobileFailure) throw error;
    const text = error instanceof Error ? error.message : "";
    if (/^[А-ЯЁ«]/.test(text) && text.length < 180) mobileError(/Слишком много/.test(text) ? 429 : 422, text);
    throw error;
  }
}
const text = (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0, max) : "";

export async function circleHome(actor: MobileActor) {
  return spoken(async () => {
    const { roomsOf, friendsList, requestsList } = await import("@/lib/social/messenger");
    const { faceMarks } = await import("@/lib/social/premium");
    const [rooms, friends, requests, marks] = await Promise.all([roomsOf(actor.id), friendsList(actor.id), requestsList(actor.id), faceMarks().catch(() => null)]);
    return {
      me: { id: actor.id, name: actor.name ?? "", image: actor.image ?? null },
      rooms, friends, requests, marks, unread: rooms.reduce((sum, room) => sum + room.unread, 0),
    };
  });
}

export type Card = { kind: "book" | "post" | "file" | "video" | "pay" | "person" | "geo"; id: string; title: string; note: string; path: string; image?: string | null; from?: string; lat?: number; lon?: number };
export async function cardsFor(sql: Sql, ids: { books: string[]; posts: string[]; mega: string[]; screen: string[]; pay?: string[]; people?: string[]; geo?: string[] }): Promise<Map<string, Card>> {
  const cards = new Map<string, Card>();
  const [books, posts, mega, screen, pay, people] = await Promise.all([
    ids.books.length ? sql<{ id: string; title: string; author: string | null }>`select id::text as id, title, author from shelf_books where id::text = any(${ids.books}::text[])` : [],
    ids.posts.length ? sql<{ id: string; body: string; name: string }>`select p.id::text as id, left(p.body, 160) as body, coalesce(u.name, 'Участник') as name from posts p left join "user" u on u.id = p.user_id where p.id::text = any(${ids.posts}::text[]) and p.hidden_at is null` : [],
    ids.mega.length ? sql<{ id: string; name: string }>`select id::text as id, name from mega_entries where id::text = any(${ids.mega}::text[]) and kind = 'file' and status = 'ok'` : [],
    ids.screen.length ? sql<{ id: string; title: string }>`select id::text as id, title from screen_videos where id::text = any(${ids.screen}::text[])` : [],
    ids.pay?.length ? sql<{ id: string; amount: number; note: string | null; from_id: string }>`select id::text as id, amount, note, from_id from wallet_transfers where id::text = any(${ids.pay}::text[])` : [],
    ids.people?.length ? sql<{ id: string; name: string | null; image: string | null; handle: string | null }>`select u.id, u.name, u.image, h.handle from "user" u left join user_handles h on h.user_id = u.id where u.id = any(${ids.people}::text[])` : [],
  ]);
  for (const row of pay) cards.set(row.id, { kind: "pay", id: row.id, title: String(Number(row.amount)), note: row.note ?? "", path: "/c/bank", from: row.from_id });
  for (const row of people) cards.set(row.id, { kind: "person", id: row.id, title: row.name || "Участник", note: row.handle ? `@${row.handle}` : "", path: "/c/messages", image: row.image });
  for (const point of ids.geo ?? []) { const at = geoPoint(point); if (at) cards.set(point, { kind: "geo", id: point, title: "Геопозиция", note: `${at.lat.toFixed(5)}, ${at.lon.toFixed(5)}`, path: "/c/messages", ...at }); }
  for (const row of books) cards.set(row.id, { kind: "book", id: row.id, title: row.title, note: row.author ?? "", path: `/c/play?book=${row.id}` });
  for (const row of posts) cards.set(row.id, { kind: "post", id: row.id, title: row.body.replace(/<[^>]*(?:>|$)/g, " ").replace(/\s+/g, " ").trim() || "Запись", note: row.name, path: `/c/feed?post=${row.id}` });
  for (const row of mega) cards.set(row.id, { kind: "file", id: row.id, title: row.name, note: "Мегадиск", path: `/api/mega/${row.id}?dl=1&room=1` });
  for (const row of screen) cards.set(row.id, { kind: "video", id: row.id, title: row.title, note: "", path: `/c/play?video=${row.id}` });
  return cards;
}

/** A message in the form a native screen draws: no internal marks to understand. */
async function drawn(rows: RoomMessage[]) {
  const parts = rows.map((row) => splitChat(row.body));
  const all = (key: "books" | "posts" | "mega" | "screen" | "pay" | "people" | "geo") => [...new Set(parts.flatMap((part) => part[key]))];
  const cards = await cardsFor(await getSql(), { books: all("books"), posts: all("posts"), mega: all("mega"), screen: all("screen"), pay: all("pay"), people: all("people"), geo: all("geo") });
  const quote = (body: string) => { if (stickerCode(body)) return "Стикер"; const parts = splitChat(splitAiNote(body).text); return parts.text || cardWords(parts); };
  return rows.map((row, index) => {
    const code = stickerCode(row.body);
    const sticker = code && isSticker(code) ? { code, url: stickerUrl(code), label: stickerLabel(code) } : null;
    const note = splitAiNote(parts[index]!.text);
    const { books, posts, mega, screen, pay, people, geo } = parts[index]!;
    return {
      ...row, body: sticker ? "" : note.text, ai: note.ai, sticker,
      cards: [...books, ...posts, ...mega, ...screen, ...pay, ...people, ...geo].flatMap((id) => { const card = cards.get(id); return card && (card.kind !== "pay" || card.from === row.userId) ? card : []; }),
      ...(row.replyTo ? { replyTo: { ...row.replyTo, body: quote(row.replyTo.body) } } : {}),
    };
  });
}

export async function circleRoom(userId: string, query: URLSearchParams) {
  return spoken(async () => {
    const { roomPageOf, stampOf } = await import("@/lib/social/messenger");
    const roomId = deskId(query.get("id"));
    const at = query.get("beforeAt");
    const before = query.get("before");
    if (query.get("stamp") === "1") return stampOf(userId, roomId);
    if (at && !Number.isFinite(Date.parse(at))) mobileError(400, "История переписки не найдена");
    const page = await roomPageOf(userId, roomId, before && at ? { id: deskId(before), createdAt: at } : undefined);
    return { rows: await drawn(page.rows), hasMore: page.hasMore };
  });
}

export async function circleFind(userId: string, query: URLSearchParams) {
  return spoken(async () => {
    await assertActive(userId);
    const q = text(query.get("q"), 120);
    if (q.length < 2) return { people: [], rooms: [], messages: [] };
    const search = await import("@/lib/social/global-search.server");
    const sql = await getSql();
    const roomId = query.get("room");
    if (roomId) return { people: [], rooms: [], messages: await search.searchRoomHistory(sql, userId, search.roomSearchInput({ roomId, query: q })) };
    const { findPeople } = await import("@/lib/social/messenger");
    const [people, rooms] = await Promise.all([findPeople(userId, q.replace(/^@/, "")), search.searchCircle(sql, userId, search.validGlobalQuery(q))]);
    return { people, rooms, messages: [] };
  });
}

export async function circleShelf(userId: string, query: URLSearchParams) {
  // Without a room: files of all chats.
  if (!query.get("room")) return spoken(async () => (await import("@/lib/social/circle-desk.server"))
    .allFiles(userId, filesInput({ tab: query.get("tab"), before: query.get("before"), query: query.get("q") })));
  return spoken(async () => (await import("@/lib/social/circle-desk.server"))
    .roomShelf(userId, shelfInput({ roomId: query.get("room"), tab: query.get("tab"), before: query.get("before") })));
}
export async function circlePeek(userId: string, query: URLSearchParams) {
  return spoken(async () => (await import("@/lib/social/circle-desk.server")).peekRoomFile(userId, deskId(query.get("id"))));
}
export async function circleAsk(userId: string, body: Record<string, unknown>) {
  return spoken(async () => {
    const desk = await import("@/lib/social/circle-desk.server");
    return typeof body.fileId === "string" ? desk.transcribeRoomFile(userId, deskId(body.fileId)) : desk.askRoom(userId, askInput(body));
  });
}

/** All sticker packs with the addresses of their pictures. */
export async function circleStickers(userId: string) {
  const { packsOf } = await import("@/lib/social/sticker-packs.server");
  const own = await packsOf(userId);
  return { packs: [...own.map(ownPack), ...STICKER_PACKS.map((pack) => ({ id: pack.id, title: pack.label, items: pack.codes.map((code) => ({ code, url: stickerUrl(code), label: stickerLabel(code) })) }))] };
}

const ownPack = (pack: StickerPackView) => ({ id: pack.id, title: pack.title, mine: pack.mine, added: pack.added, author: pack.author, own: true, items: pack.items.map((item) => ({ ...item, label: "Стикер" })) });

/** One picture for a pack, as raw bytes: PNG or WebP. */
export async function circleSticker(request: Request): Promise<Response> {
  if (!mobileMutationAllowed(request)) return mobileErrorReply(request, 403, "Запрос не с доверенного адреса приложения");
  const userId = await reader(request);
  if (userId instanceof Response) return userId;
  const { putSticker, smallBody } = await import("@/lib/social/sticker-packs.server");
  const bytes = await smallBody(request, MAX_STICKER_BYTES);
  if (!bytes) return mobileErrorReply(request, 413, "Стикер больше 512 КБ");
  try { return mobileJson(request, { pack: ownPack(await putSticker(userId, new URL(request.url).searchParams.get("pack"), bytes)) }); }
  catch (error) { return mobileErrorReply(request, 400, error instanceof Error && /^[А-ЯЁ]/.test(error.message) ? error.message : "Стикер не сохранился"); }
}

const STORY_ERRORS: Record<string, string> = {
  not_found: "Этой истории уже нет", story_unavailable: "Этой истории уже нет", invalid_media: "Файл не открывается. Подойдут фото и видео до 2 минут",
  unsupported_media: "Подойдут фото JPEG, PNG, WebP и видео MP4, WebM", too_large: "Файл больше 50 МБ", story_limit: "Можно держать 5 историй и выкладывать 12 за сутки",
  forbidden: "Сейчас вы не можете публиковать истории", storage_unavailable: "Хранилище историй не отвечает. Попробуйте позже",
  story_reply_forbidden: "Ответить на историю может только друг автора", story_reply_rate_limit: "Слишком много сообщений. Подождите немного", story_bad_reply: "Напишите ответ до 3900 символов",
};
/** Stories answer with codes for the site; the app shows words. */
async function storyResult(answer: Response): Promise<Record<string, unknown>> {
  const data = answer.status === 204 ? {} : (await answer.json().catch(() => ({}))) as Record<string, unknown>;
  if (!answer.ok) mobileError(answer.status, STORY_ERRORS[String(data.code)] ?? "Истории сейчас недоступны");
  return answer.status === 204 ? { ok: true } : data;
}
export async function circleStoryList(userId: string) {
  return storyResult(await (await import("@/lib/social/circle-stories.server")).storiesOf.list(userId));
}
/** A photo or a clip as raw bytes, published for 24 hours. */
export async function circleStoryPublish(request: Request): Promise<Response> {
  if (!mobileMutationAllowed(request)) return mobileErrorReply(request, 403, "Запрос не с доверенного адреса приложения");
  const userId = await reader(request);
  if (userId instanceof Response) return userId;
  try { return mobileJson(request, await storyResult(await (await import("@/lib/social/circle-stories.server")).storiesOf.publish(request, userId))); }
  catch (error) { return error instanceof MobileFailure ? mobileErrorReply(request, error.status, error.message) : mobileErrorReply(request, 503, "Истории сейчас недоступны"); }
}
export async function circleStoryMedia(request: Request): Promise<Response> {
  const userId = await reader(request);
  if (userId instanceof Response) return userId;
  return (await import("@/lib/social/circle-stories.server")).storyMediaFor(request, userId, new URL(request.url).searchParams.get("id") ?? "");
}
async function storyAct(userId: string, action: string, storyId: unknown, words: unknown) {
  const stories = await import("@/lib/social/circle-stories.server");
  if (!stories.isStoryId(storyId)) mobileError(404, "Этой истории уже нет");
  if (action === "story-reply") return storyResult(await (await import("@/lib/social/circle-story-links.server")).replyToStoryAs(userId, storyId, typeof words === "string" ? words : null));
  const act = { "story-view": stories.storiesOf.view, "story-views": stories.storiesOf.views, "story-delete": stories.storiesOf.remove }[action];
  return act ? storyResult(await act(userId, storyId)) : mobileError(400, "Действие не найдено");
}

/** Everything that changes something in the messenger. One address: `action` says what to do. */
export async function circleAct(userId: string, body: Record<string, unknown>) {
  return spoken(async () => {
    const chat = await import("@/lib/social/messenger");
    const manage = await import("@/lib/social/circle-management.server");
    await assertActive(userId);
    const room = () => deskId(body.roomId);
    const message = () => deskId(body.messageId);
    const person = () => deskId(body.personId);
    const done = { ok: true } as const;
    switch (body.action) {
      case "send": {
        const sticker = typeof body.sticker === "string" && isSticker(body.sticker) ? stickerBody(body.sticker) : "";
        const words = sticker || text(body.text, 4_000);
        if (!words) mobileError(400, "Напишите сообщение");
        return chat.deliverRoomMessage(userId, { roomId: room(), body: words, files: [], replyToId: body.replyToId == null ? null : deskId(body.replyToId) });
      }
      case "later-list": return { rows: (await (await import("@/lib/social/later.server")).laterList(userId, body.roomId)).map(({ body: words, ...row }) => {
        const code = stickerCode(words), sticker = code && isSticker(code) ? { code, url: stickerUrl(code), label: stickerLabel(code) } : null;
        return { ...row, text: sticker ? "" : splitAiNote(splitChat(words).text).text, sticker };
      }) };
      case "later": {
        const sticker = typeof body.sticker === "string" && isSticker(body.sticker) ? stickerBody(body.sticker) : "";
        return (await import("@/lib/social/later.server")).laterPut(userId, { roomId: body.roomId, body: sticker || body.text, uploads: body.uploads, replyToId: body.replyToId, dueAt: body.dueAt });
      }
      case "later-change": return (await import("@/lib/social/later.server")).laterChange(userId, { id: body.id, do: body.do, body: body.text, dueAt: body.dueAt });
      // Vubles to a person of this chat. The card of the message reads the sum from the bank.
      case "money": {
        const bank = await import("@/lib/social/bank");
        // A group sends to one of its members, a private chat to the only other one.
        await chat.assertRoomWriter(userId, room());
        const sql = await getSql();
        const others = await sql<{ user_id: string }>`select user_id from room_members where room_id = ${room()} and user_id <> ${userId}`;
        const peer = others.length === 1 ? others[0]!.user_id : others.find((one) => one.user_id === body.toId)?.user_id;
        if (!peer) mobileError(422, others.length ? "Выберите, кому перевести" : "Здесь некому перевести вубли");
        const input = bank.sendInput({ ...body, toId: peer });
        const id = crypto.randomUUID();
        await bank.sendVubli(userId, input, id);
        // The money has moved already: a refused message must not look like a refused transfer.
        const sent = await chat.deliverRoomMessage(userId, { roomId: room(), body: payMark(id), files: [], replyToId: null, quiet: true }).catch(() => null);
        return { ok: true, id: sent?.id ?? null };
      }
      case "contact": {
        const who = person();
        if (who !== userId && !(await chat.friendsList(userId)).some((friend) => friend.id === who)) mobileError(422, "Поделиться можно контактом друга");
        return chat.deliverRoomMessage(userId, { roomId: room(), body: personMark(who), files: [], replyToId: null });
      }
      case "spot": {
        const mark = geoMark(Number(body.lat), Number(body.lon));
        if (!mark) mobileError(400, "Место не определилось");
        return chat.deliverRoomMessage(userId, { roomId: room(), body: mark, files: [], replyToId: null });
      }
      case "place": {
        const source = (["book", "video", "disk", "post", "mega"] as const).find((item) => item === body.source);
        if (!source) mobileError(400, "Нечего отправить");
        return chat.deliverFromPlace(userId, { roomId: room(), source, id: deskId(body.id) });
      }
      case "heart": {
        const { ensureMessageLikes } = await import("@/lib/social/message-likes.server");
        await ensureMessageLikes();
        return manage.setCircleHeart(userId, { roomId: room(), messageId: message(), liked: body.on === true });
      }
      case "react": return { reactions: await manage.setCircleReaction(userId, { roomId: room(), messageId: message(), reaction: parseCircleReaction(body.reaction), active: body.on === true }) };
      case "edit": {
        const words = text(body.text, 4_000);
        if (!words) mobileError(400, "Введите текст до 4000 символов");
        await manage.changeRoomMessage(userId, { roomId: room(), messageId: message(), action: "edit", body: words });
        return done;
      }
      case "delete": case "hide":
        await manage.changeRoomMessage(userId, { roomId: room(), messageId: message(), action: body.action, body: "" });
        return done;
      case "forward": return manage.forwardRoomText(userId, room(), message(), deskId(body.toRoomId));
      case "clear": await manage.hideCircleHistory(userId, room()); return done;
      case "open": return chat.dmWith(userId, body.personId == null ? userId : person());
      case "group": {
        const title = text(body.title, 48);
        const members = Array.isArray(body.members) ? [...new Set(body.members.map(deskId))] : [];
        if (!title || !members.length || members.length > 11) mobileError(400, "Нужны название и от 1 до 11 друзей");
        return chat.makeGroup(userId, { title, members });
      }
      case "rename": {
        const title = text(body.title, 48);
        if (!title) mobileError(400, "Назовите группу");
        await manage.modifyCircleGroup(userId, room(), { action: "rename", title });
        return done;
      }
      case "add": case "remove": case "transfer": await manage.modifyCircleGroup(userId, room(), { action: body.action, personId: person() }); return done;
      case "pack-new": { const { makePack } = await import("@/lib/social/sticker-packs.server"); return { pack: ownPack(await makePack(userId, body.title)) }; }
      case "pack-of": { const { packOfSticker } = await import("@/lib/social/sticker-packs.server"); return { pack: ownPack(await packOfSticker(userId, typeof body.sticker === "string" ? body.sticker.replace(/^u-/, "") : "")) }; }
      case "pack-rename": case "pack-delete": case "pack-drop-sticker": case "pack-add": case "pack-remove": {
        const { changePack } = await import("@/lib/social/sticker-packs.server");
        await changePack(userId, { op: body.action.slice(5) as "rename" | "delete" | "drop-sticker" | "add" | "remove", id: body.packId, title: body.title, stickerId: body.stickerId });
        return done;
      }
      case "story-view": case "story-views": case "story-delete": case "story-reply": return storyAct(userId, body.action, body.storyId, body.text);
      case "post-like": case "post-delete": case "post-share": case "post-report": case "post-preview": case "post-later": case "person": return (await import("./wall.server")).wallAct(userId, body);
      case "pin": case "mute": case "unread": case "drop": await manage.setRoomState(userId, room(), body.action, body.on !== false); return done;
      case "leave": await chat.leaveGroup(userId, room()); return done;
      case "members": {
        const sql = await getSql();
        const rows = await sql<{ id: string; name: string; image: string | null; owner: boolean }>`
          select u.id, coalesce(u.name, 'Участник') as name, u.image, r.created_by = u.id as owner
          from rooms r join room_members me on me.room_id = r.id and me.user_id = ${userId}
          join room_members m on m.room_id = r.id join "user" u on u.id = m.user_id
          where r.id = ${room()} and r.kind = 'group' order by owner desc, m.joined_at, u.id
        `;
        return { members: rows };
      }
      case "friend": await chat.askFriend(userId, person()); return done;
      case "accept": case "decline": await chat.answerFriend(userId, { id: person(), accept: body.action === "accept" }); return done;
      case "unfriend": await manage.changeCircleContact(userId, person(), "remove"); return done;
      case "block": case "unblock": await manage.changeCircleContact(userId, person(), body.action); return done;
      case "blocked": {
        const sql = await getSql();
        return { people: await sql`select u.id, coalesce(u.name, 'Участник') as name, u.image from circle_blocks b join "user" u on u.id = b.blocked_id where b.blocker_id = ${userId} order by b.created_at desc limit 500` };
      }
      case "report": {
        const { reportContent } = await import("@/lib/social/support");
        return reportContent(userId, { targetType: "message", targetId: message(), reason: reasonOf(body.reason), comment: text(body.comment, 500) });
      }
      default: return mobileError(400, "Действие не найдено");
    }
  });
}

/** The person behind a request that does not carry JSON. */
export async function reader(request: Request): Promise<string | Response> {
  const actor = await mobileActor(request);
  if (!actor) return mobileErrorReply(request, 401, "Нужен аккаунт");
  try { await assertActive(actor.id); } catch { return mobileErrorReply(request, 403, "Доступ ограничен"); }
  return actor.id;
}

export async function circleFile(request: Request): Promise<Response> {
  const userId = await reader(request);
  if (userId instanceof Response) return userId;
  return (await import("@/lib/social/circle-files")).readCircleFile(request, new URL(request.url).searchParams.get("id") ?? "", userId);
}
export async function circleLive(request: Request): Promise<Response> {
  const userId = await reader(request);
  if (userId instanceof Response) return userId;
  return (await import("@/lib/social/circle-realtime.server")).handleCircleStream(request, userId);
}
/** Notifications of the person over one quiet connection. */
export async function noticeLive(request: Request): Promise<Response> {
  const userId = await reader(request);
  if (userId instanceof Response) return userId;
  const [{ noticeStream }, { firebaseReady, noteTimeZone }] = await Promise.all([import("@/lib/social/app-notices.server"), import("@/lib/social/push.server")]);
  void noteTimeZone(userId, new URL(request.url).searchParams.get("tz")).catch(() => undefined);
  return noticeStream(request, userId, await firebaseReady());
}
export async function circleUpload(request: Request): Promise<Response> {
  if (!mobileMutationAllowed(request)) return mobileErrorReply(request, 403, "Запрос не с доверенного адреса приложения");
  // A piece of a file is at most 2 MB, a third more in base64.
  if (request.headers.get("content-type") !== "application/octet-stream" && Number(request.headers.get("content-length")) > 2_900_000) return mobileErrorReply(request, 413, "Слишком большой запрос");
  const userId = await reader(request);
  if (userId instanceof Response) return userId;
  return (await import("@/lib/social/circle-files")).handleCircleUpload(request, userId);
}
/** A public page's title and picture. Signed-in people only, so the address is not an open proxy. */
export async function circleLink(request: Request): Promise<Response> {
  const userId = await reader(request);
  if (userId instanceof Response) return userId;
  return (await import("@/lib/link-preview.server")).handleLinkPreview(request);
}
