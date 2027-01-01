import { getSql } from "@/lib/db";
import { DOCUMENT_MAX, documentKind, isSiteAsset } from "@/lib/files/document-kind";
import { DISK_COST, DISK_STEP, diskName, newId, readDisk } from "@/lib/social/disk";
import { DISK_ID } from "@/lib/social/disk-path";
import { MEGA_CHUNK } from "@/lib/social/mega-plan";
import { priceOf } from "@/lib/social/prices";
import { isUniqueViolation } from "@/lib/social/sql-error";
import { MAIN_ORIGIN as SITE_URL } from "@/lib/site-hosts";
import { MobileFailure, mobileActor, mobileError, mobileErrorReply, mobileJson, mobileMutationAllowed } from "./http.server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const said = async <T>(work: () => Promise<T>): Promise<T> => {
  try { return await work(); } catch (error) {
    // The app asks how much has arrived and goes on from there.
    if (error instanceof Error && (/не отвечает|не ответил/.test(error.message) || error instanceof (await import("@/lib/files/stream-in.server")).StreamBreak)) return mobileError(503, error.message);
    if (error instanceof Error && /^[А-ЯЁ]/.test(error.message) && error.message.length < 180) return mobileError(/не найден/i.test(error.message) ? 404 : 400, error.message);
    throw error;
  }
};
const desk = async () => (await import("@/lib/social/mega")).megaDesk();
const archives = () => import("@/lib/files/archive.server");
const text = (value: unknown, size = 200) => (typeof value === "string" ? value.trim().slice(0, size) : "");
const diskId = (value: unknown) => (typeof value === "string" && DISK_ID.test(value) ? value : mobileError(404, "Файл не найден"));
const megaId = (value: unknown) => (typeof value === "string" && UUID.test(value) ? value : mobileError(404, "Файл не найден"));
const idsOf = (value: unknown, shape: RegExp) => {
  const ids = Array.isArray(value) ? [...new Set(value.filter((id): id is string => typeof id === "string" && shape.test(id)))].slice(0, 500) : [];
  return ids.length ? ids : mobileError(400, "Ничего не выбрано");
};

type Item = { id: string; folder: boolean; name: string; size: number; mime: string; at: string | null; count?: number; link?: string; sent?: boolean };

async function diskView(userId: string, folder: string | null) {
  const sql = await getSql();
  const [disk, folders, share, price] = await Promise.all([
    readDisk(userId),
    sql<{ id: string; name: string; n: number }>`select d.id, d.name, ((select count(*) from disk_files f where f.folder_id = d.id and f.user_id = d.user_id)
        + (select count(*) from file_uploads u where u.folder_id = d.id and u.user_id = d.user_id and u.received = u.size))::int as n
      from disk_folders d where d.user_id = ${userId} order by lower(d.name)`,
    sql<{ token: string }>`select token from disk_shares where user_id = ${userId}`,
    priceOf("disk", DISK_COST),
  ]);
  const here = folders.find((row) => row.id === folder);
  if (folder && !here) return mobileError(404, "Папка не найдена");
  const items: Item[] = [
    ...(folder ? [] : folders.map((row) => ({ id: row.id, folder: true, name: row.name, size: 0, mime: "", at: null, count: Number(row.n) }))),
    ...disk.files.filter((file) => (file.folderId ?? null) === folder).map((file) => ({ id: file.id, folder: false, name: file.name, size: file.bytes, mime: file.mime, at: file.createdAt, sent: file.sent })),
  ];
  return {
    place: "disk", used: disk.used, quota: disk.quota, price, step: DISK_STEP, active: true, uploadMax: DOCUMENT_MAX, crumbs: here ? [{ id: here.id, name: here.name }] : [],
    share: share[0] ? `${SITE_URL}/d/${share[0].token}` : null, items,
  };
}

async function megaView(userId: string, folder: string | null) {
  const sql = await getSql();
  const [view, links, counts] = await Promise.all([
    (await desk()).view(userId, folder),
    sql<{ entry_id: string; token: string }>`select entry_id, token from mega_shares where user_id = ${userId}`,
    sql<{ id: string; n: number }>`select parent_id as id, count(*)::int as n from mega_entries where user_id = ${userId} and status = 'ok' and parent_id is not null group by parent_id`,
  ]);
  const link = new Map(links.map((row) => [row.entry_id, `${SITE_URL}/d/${row.token}`]));
  const count = new Map(counts.map((row) => [row.id, Number(row.n)]));
  return {
    place: "mega", used: view.used, quota: view.quota, price: view.price, days: view.days, until: view.until, active: view.active, verified: view.verified, ready: view.ready,
    uploadMax: view.quota, chunk: MEGA_CHUNK, flow: true, crumbs: view.crumbs, share: null,
    items: view.entries.map((row): Item => ({ id: row.id, folder: row.kind === "folder", name: row.name, size: row.bytes, mime: row.mime, at: row.createdAt, count: row.kind === "folder" ? count.get(row.id) ?? 0 : undefined, link: link.get(row.id) })),
  };
}

/** Both places at once: found by a part of the name, whatever folder it is in. */
export async function findFiles(userId: string, words: string) {
  if (words.length < 2) return { items: [] };
  // Every word has to be there, in any order; ё and е are one letter.
  const like = words.toLocaleLowerCase("ru").replace(/ё/g, "е").split(/\s+/).filter(Boolean).slice(0, 6).map((word) => `%${word.replace(/[\\%_]/g, "\\$&")}%`);
  const sql = await getSql();
  const [disk, mega] = await Promise.all([
    sql<{ id: string; name: string; bytes: number; mime: string; at: string; folder: string | null; room: string | null }>`select f.id, f.name, f.bytes, f.mime, f.created_at::text as at, f.folder_id as folder, d.name as room
      from (select id, user_id, name, bytes, mime, created_at, folder_id from disk_files union all select id, user_id, name, size, mime, created_at, folder_id from file_uploads where room_id = 'chat' and received = size) f
      left join disk_folders d on d.id = f.folder_id and d.user_id = f.user_id where f.user_id = ${userId} and replace(lower(f.name), 'ё', 'е') like all(${like}::text[]) order by f.created_at desc limit 60`,
    sql<{ id: string; name: string; bytes: number | string; mime: string; at: string; kind: string; folder: string | null; room: string | null }>`select e.id, e.name, e.bytes, e.mime, e.created_at::text as at, e.kind, e.parent_id as folder, p.name as room
      from mega_entries e left join mega_entries p on p.id = e.parent_id and p.user_id = e.user_id
      where e.user_id = ${userId} and e.status = 'ok' and (e.expires_at is null or e.expires_at > now()) and replace(lower(e.name), 'ё', 'е') like all(${like}::text[]) order by e.kind desc, e.created_at desc limit 60`,
  ]);
  return { items: [
    ...mega.map((row) => ({ place: "mega", id: row.id, folder: row.kind === "folder", name: row.name, size: Number(row.bytes) || 0, mime: row.mime, at: row.at, parent: row.folder, parentName: row.room })),
    ...disk.map((row) => ({ place: "disk", id: row.id, folder: false, name: row.name, size: Number(row.bytes), mime: row.mime, at: row.at, parent: row.folder, parentName: row.room })),
  ] };
}

/** Folders to move into, with their full way from the top. */
async function foldersOf(userId: string, place: string) {
  const sql = await getSql();
  if (place !== "mega") return { folders: (await sql<{ id: string; name: string }>`select id, name from disk_folders where user_id = ${userId} order by lower(name)`).map((row) => ({ id: row.id, name: row.name, depth: 0 })) };
  const rows = await sql<{ id: string; name: string; depth: number }>`
    with recursive tree as (
      select id, name, 0 as depth, array[lower(name)] as way from mega_entries where user_id = ${userId} and kind = 'folder' and status = 'ok' and parent_id is null
      union all select e.id, e.name, t.depth + 1, t.way || lower(e.name) from mega_entries e join tree t on e.parent_id = t.id where e.user_id = ${userId} and e.kind = 'folder' and e.status = 'ok' and t.depth < 24
    ) select id, name, depth from tree order by way limit 500`;
  return { folders: rows.map((row) => ({ id: row.id, name: row.name, depth: Number(row.depth) })) };
}

export function storageFor(userId: string, query: URLSearchParams) {
  return said<unknown>(async () => {
    const place = query.get("place") ?? "disk";
    const folder = query.get("folder") || null;
    if (place === "find") return findFiles(userId, text(query.get("q"), 80));
    if (query.get("folders") === "1") return foldersOf(userId, place);
    return place === "mega" ? megaView(userId, folder ? megaId(folder) : null) : diskView(userId, folder ? diskId(folder) : null);
  });
}

export function storageAct(userId: string, body: Record<string, unknown>) {
  return said<unknown>(async () => {
    const sql = await getSql();
    const folder = body.folder == null || body.folder === "" ? null : body.folder;
    switch (body.action) {
      case "disk-buy": return (await import("@/lib/social/disk.fn")).purchaseDiskSpace(userId, UUID.test(text(body.once)) ? text(body.once) : undefined);
      case "disk-folder":
        try { const id = newId(); await sql`insert into disk_folders (id, user_id, name) values (${id}, ${userId}, ${diskName(text(body.name))})`; return { id }; }
        catch (error) { if (isUniqueViolation(error)) return mobileError(400, "Такая папка уже есть"); throw error; }
      case "disk-rename": {
        const id = diskId(body.id), name = diskName(text(body.name));
        try {
          const done = body.isFolder === true
            ? await sql`update disk_folders set name = ${name} where id = ${id} and user_id = ${userId} returning id`
            : await sql`with sent as (update file_uploads set name = ${name} where id = ${id} and user_id = ${userId} and room_id = 'chat' returning id),
                kept as (update disk_files set name = ${name} where id = ${id} and user_id = ${userId} returning id) select id from sent union all select id from kept`;
          return done.length ? { ok: true } : mobileError(404, "Файл не найден");
        } catch (error) { if (isUniqueViolation(error)) return mobileError(400, "Такое имя уже есть"); throw error; }
      }
      case "disk-move": {
        const ids = idsOf(body.ids, DISK_ID), to = folder ? diskId(folder) : null;
        if (to && !(await sql`select id from disk_folders where id = ${to} and user_id = ${userId}`).length) return mobileError(404, "Папка не найдена");
        await sql`update disk_files set folder_id = ${to} where user_id = ${userId} and id = any(${ids}::text[])`;
        await sql`update file_uploads set folder_id = ${to} where user_id = ${userId} and room_id = 'chat' and id = any(${ids}::text[])`;
        return { ok: true };
      }
      case "disk-delete": {
        const ids = idsOf(body.ids, DISK_ID);
        await sql`delete from disk_files where user_id = ${userId} and id = any(${ids}::text[])`;
        await sql`with gone as (delete from file_uploads where user_id = ${userId} and room_id = 'chat' and id = any(${ids}::text[]) returning id) delete from file_chunks where id in (select id from gone)`;
        await sql`delete from disk_folders where user_id = ${userId} and id = any(${ids}::text[])`;
        return { ok: true };
      }
      case "disk-share": {
        await sql`insert into disk_shares (user_id, token) values (${userId}, ${newId()}) on conflict (user_id) do nothing`;
        const rows = await sql<{ token: string }>`select token from disk_shares where user_id = ${userId}`;
        return { url: `${SITE_URL}/d/${rows[0].token}` };
      }
      case "disk-pack": return archives().then((work) => work.packFiles(userId, "disk", idsOf(body.ids, DISK_ID), text(body.name, 75), folder ? diskId(folder) : null));
      case "disk-unpack": return archives().then((work) => work.unpackFile(userId, "disk", diskId(body.id), null));
      case "disk-to-mega": return archives().then((work) => work.copyToMega(userId, idsOf(body.ids, DISK_ID), folder ? megaId(folder) : null));
      case "mega-pack": return archives().then((work) => work.packFiles(userId, "mega", idsOf(body.ids, UUID), text(body.name, 75), folder ? megaId(folder) : null));
      case "mega-unpack": return archives().then((work) => work.unpackFile(userId, "mega", megaId(body.id), folder ? megaId(folder) : null));
      case "job": return archives().then((work) => work.fileJob(userId, text(body.id)));
      case "job-stop": return archives().then((work) => { work.stopFileJob(userId, text(body.id)); return { ok: true }; });
      case "disk-unshare": await sql`delete from disk_shares where user_id = ${userId}`; return { ok: true };
      case "mega-buy": { const offer = await (await import("@/lib/social/mega")).purchaseMega(userId, UUID.test(text(body.once)) ? text(body.once) : undefined); return { until: offer.until }; }
      case "mega-folder": await (await import("@/lib/social/mega")).createMegaFolderForUser(userId, text(body.name), folder ? megaId(folder) : null); return { ok: true };
      case "mega-rename": await (await desk()).rename(userId, megaId(body.id), text(body.name)); return { ok: true };
      case "mega-move": await (await desk()).move(userId, idsOf(body.ids, UUID), folder ? megaId(folder) : null); return { ok: true };
      case "mega-delete": { const { drop } = await desk(); for (const id of idsOf(body.ids, UUID)) await drop(userId, id); return { ok: true }; }
      case "mega-share": return { url: `${SITE_URL}/d/${(await (await desk()).share(userId, megaId(body.id))).token}` };
      case "mega-unshare": await sql`delete from mega_shares where entry_id = ${megaId(body.id)} and user_id = ${userId}`; return { ok: true };
      // A big file goes in pieces: begin, send the pieces to /storage/upload, finish.
      case "mega-begin": { const id = await (await import("@/lib/social/mega")).beginMegaUpload(userId, text(body.name) || "файл", folder ? megaId(folder) : null, text(body.mime, 120), Number(body.size), megaId(body.id)); return { id, received: await (await import("@/lib/social/mega")).uploadOffset(userId, id) }; }
      case "mega-status": return { received: await (await import("@/lib/social/mega")).uploadOffset(userId, megaId(body.id)) };
      case "mega-finish": await (await import("@/lib/social/mega")).finishMegaUpload(userId, megaId(body.id)); return { ok: true };
      case "mega-cancel": await (await import("@/lib/social/mega")).cancelMegaUpload(userId, megaId(body.id)); return { ok: true };
      default: return mobileError(400, "Действие не найдено");
    }
  });
}

/** Raw bytes: a whole small file for the Disk, or one piece of a big file for the Megadisk. */
export async function storageUpload(request: Request): Promise<Response> {
  if (!mobileMutationAllowed(request)) return mobileErrorReply(request, 403, "Запрос не с доверенного адреса приложения");
  try {
    const actor = await mobileActor(request);
    if (!actor) return mobileErrorReply(request, 401, "Нужен аккаунт");
    const { assertActive } = await import("@/lib/social/access");
    await assertActive(actor.id);
    const { smallBody } = await import("@/lib/social/sticker-packs.server");
    const query = new URL(request.url).searchParams;
    return mobileJson(request, await said(async () => {
      if (query.get("place") === "mega") {
        const id = megaId(query.get("id")), offset = Number(query.get("offset"));
        if (!Number.isSafeInteger(offset) || offset < 0) return mobileError(400, "Кусок не на месте");
        const length = Number(request.headers.get("content-length"));
        if (query.get("flow") === "1" && request.body) return { received: await (await import("@/lib/social/mega")).streamMega(actor.id, id, offset, request.body, length) };
        const bytes = await smallBody(request, MEGA_CHUNK);
        if (!bytes?.length) return mobileError(413, "Кусок файла не принят");
        await (await import("@/lib/social/mega")).writeMegaChunk(actor.id, id, offset, bytes);
        return { ok: true };
      }
      // Older apps still offer to upload here by hand.
      const name = text(query.get("name"), 75);
      if (!(documentKind(name) || isSiteAsset(name))) return mobileError(400, "Диск хранит файлы для ИИ. Свои файлы загружайте на Мегадиск");
      const bytes = await smallBody(request, DOCUMENT_MAX);
      if (!bytes?.length) return mobileError(413, "Файл пустой или больше 3 МБ. Большие файлы загружайте на Мегадиск");
      const folder = query.get("folder");
      const { saveDiskDocument } = await import("@/lib/files/documents.fn");
      return saveDiskDocument(actor.id, { name, bytes, folder: folder ? diskId(folder) : null });
    }));
  } catch (error) {
    if (error instanceof MobileFailure) return mobileErrorReply(request, error.status, error.message);
    if (error instanceof Error && /^[А-ЯЁ]/.test(error.message) && error.message.length < 180) return mobileErrorReply(request, 400, error.message);
    return mobileErrorReply(request, 503, "Файл не загрузился. Попробуйте ещё раз");
  }
}
