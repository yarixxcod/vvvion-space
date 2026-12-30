import { createAgentFolder, saveAgentBytes } from "@/lib/ai/agent-files.server";
import { getSql } from "@/lib/db";
import { mimeByName } from "@/lib/files/mime-name";
import { gather, inPieces, listZip, openEntry, packZip, safePath, ZIP_FILES, zipSize, type ReadPart, type ZipSource } from "@/lib/files/zip";
import { beginMegaUpload, cancelMegaUpload, createMegaFolderForUser, finishMegaUpload, readMegaDownload, writeMegaChunk } from "@/lib/social/mega";
import { entryName, MEGA_CHUNK, MEGA_QUOTA, siblingName } from "@/lib/social/mega-plan";

/** Long work with files goes on by itself: the screen only asks how far it is. */
export type FileJob = { id: string; kind: "pack" | "unpack" | "copy"; place: "disk" | "mega"; name: string; done: number; total: number; state: "work" | "done" | "failed"; error?: string; skipped?: number; folder?: string | null };
type Held = FileJob & { userId: string; at: number; stop: AbortController };
type Place = "disk" | "mega";
type Found = { id: string; path: string; mime: string; size: number; open: () => AsyncIterable<Uint8Array> };

/** The Disk keeps files inside the database, a big archive does not belong there. */
const DISK_ZIP = 40 * 1024 * 1024;
/** An archive that fits is read once instead of twice for every file in it. */
const AT_ONCE = 48 * 1024 * 1024;
const jobs = new Map<string, Held>();

export function fileJob(userId: string, id: string): FileJob {
  const job = jobs.get(id);
  if (!job || job.userId !== userId) return { id, kind: "pack", place: "disk", name: "", done: 0, total: 0, state: "failed", error: "Работа прервалась. Начните ещё раз" };
  const { userId: _user, at: _at, stop: _stop, ...shown } = job;
  return shown;
}
export function stopFileJob(userId: string, id: string) {
  const job = jobs.get(id);
  if (job?.userId === userId && job.state === "work") job.stop.abort();
}

function begin(userId: string, first: Pick<FileJob, "kind" | "place" | "name" | "total">, work: (job: Held) => Promise<void>): FileJob {
  const now = Date.now();
  for (const [id, job] of jobs) if (job.state !== "work" && now - job.at > 15 * 60_000) jobs.delete(id);
  if ([...jobs.values()].some((job) => job.userId === userId && job.state === "work")) throw new Error("Дождитесь конца прошлой работы с файлами");
  const job: Held = { ...first, id: crypto.randomUUID(), done: 0, state: "work", userId, at: now, stop: new AbortController() };
  jobs.set(job.id, job);
  void work(job).then(() => { job.done = job.total; job.state = "done"; }, (error: unknown) => {
    job.state = "failed";
    job.error = job.stop.signal.aborted ? "Остановлено" : error instanceof Error && /^[А-ЯЁ]/.test(error.message) ? error.message : "Не получилось. Попробуйте ещё раз";
  }).finally(() => { job.at = Date.now(); });
  return fileJob(userId, job.id);
}

/** Counts what has gone through and stops when asked. */
async function* counted(job: Held, parts: AsyncIterable<Uint8Array>): AsyncGenerator<Uint8Array> {
  for await (const part of parts) {
    job.stop.signal.throwIfAborted();
    job.done = Math.min(job.total, job.done + part.length);
    yield part;
  }
}

async function* megaBytes(userId: string, id: string, range?: { start: number; end: number }): AsyncGenerator<Uint8Array> {
  const { response } = await readMegaDownload(userId, id, range);
  if (!response.ok || !response.body) throw new Error("Файл не открылся");
  const reader = response.body.getReader();
  try {
    for (;;) {
      const step = await reader.read();
      if (step.done) return;
      yield step.value;
    }
  } finally { await reader.cancel().catch(() => undefined); }
}
async function* diskBytes(userId: string, id: string): AsyncGenerator<Uint8Array> {
  const sql = await getSql();
  const [file] = await sql<{ data: string }>`select data from disk_files where id = ${id} and user_id = ${userId}`;
  if (file) { yield Buffer.from(file.data, "base64"); return; }
  const parts = await sql<{ idx: number }>`select c.idx from file_chunks c join file_uploads u on u.id = c.id where u.id = ${id} and u.user_id = ${userId} and u.room_id = 'chat' order by c.idx`;
  if (!parts.length) throw new Error("Файл не найден");
  const { openPiece } = await import("@/lib/seal/seal.server");
  for (const { idx } of parts) {
    const [row] = await sql<{ data: string }>`select data from file_chunks where id = ${id} and idx = ${idx}`;
    yield await openPiece(id, Number(idx), row?.data ?? "");
  }
}

/** Chosen files and everything inside chosen folders, with their way from here. */
async function collect(userId: string, place: Place, ids: string[]): Promise<Found[]> {
  const sql = await getSql();
  const rows = place === "mega"
    ? await sql<{ id: string; path: string; mime: string; size: number | string }>`
      with recursive tree as (
        select id, kind, name as path, mime, bytes, 0 as depth from mega_entries where user_id = ${userId} and status = 'ok' and id = any(${ids}::text[])
        union all select e.id, e.kind, t.path || '/' || e.name, e.mime, e.bytes, t.depth + 1 from mega_entries e join tree t on e.parent_id = t.id
          where e.user_id = ${userId} and e.status = 'ok' and t.kind = 'folder' and t.depth < 24
      ) select id, path, mime, bytes as size from tree where kind = 'file' order by path limit ${ZIP_FILES + 1}`
    : await sql<{ id: string; path: string; mime: string; size: number | string }>`
      select f.id, case when f.folder_id = any(${ids}::text[]) then d.name || '/' else '' end || f.name as path, f.mime, f.size
      from (select id, user_id, name, mime, bytes as size, folder_id from disk_files where user_id = ${userId}
        union all select id, user_id, name, mime, size, folder_id from file_uploads where user_id = ${userId} and room_id = 'chat' and received = size) f
      left join disk_folders d on d.id = f.folder_id and d.user_id = f.user_id
      where f.id = any(${ids}::text[]) or f.folder_id = any(${ids}::text[]) order by path limit ${ZIP_FILES + 1}`;
  if (!rows.length) throw new Error("Здесь нет файлов");
  if (rows.length > ZIP_FILES) throw new Error(`За один раз можно взять до ${ZIP_FILES} файлов`);
  // Names on the Disk may repeat, in an archive they may not.
  const rooms = new Map<string, Set<string>>();
  return rows.map((row) => {
    const cut = row.path.lastIndexOf("/") + 1, room = row.path.slice(0, cut);
    const names = rooms.get(room) ?? new Set<string>();
    const name = siblingName(row.path.slice(cut), names);
    rooms.set(room, names.add(name));
    return { id: row.id, path: room + name, mime: row.mime, size: Number(row.size), open: () => (place === "mega" ? megaBytes(userId, row.id) : diskBytes(userId, row.id)) };
  });
}

async function takenNames(userId: string, folder: string | null): Promise<Set<string>> {
  const sql = await getSql();
  return new Set((await sql<{ name: string }>`select name from mega_entries where user_id = ${userId} and parent_id is not distinct from ${folder} and status = 'ok'`).map((row) => row.name));
}
async function putMega(job: Held, name: string, folder: string | null, size: number, parts: AsyncIterable<Uint8Array>) {
  const { userId } = job;
  const free = siblingName(entryName(name), await takenNames(userId, folder));
  const id = await beginMegaUpload(userId, free, folder, mimeByName(name), size);
  try {
    let at = 0;
    for await (const piece of inPieces(parts, MEGA_CHUNK)) {
      job.stop.signal.throwIfAborted();
      await writeMegaChunk(userId, id, at, piece);
      at += piece.length;
    }
    await finishMegaUpload(userId, id);
  } catch (error) {
    await cancelMegaUpload(userId, id).catch(() => undefined);
    throw error;
  }
}

const zipName = (value: string) => `${entryName(value.replace(/\.zip$/i, "")).slice(0, 70).trim()}.zip`;

export async function packFiles(userId: string, place: Place, ids: string[], name: string, folder: string | null): Promise<FileJob> {
  const files = await collect(userId, place, ids);
  const size = zipSize(files), title = zipName(name || "Архив");
  if (place === "disk" && size > DISK_ZIP) throw new Error("На Диске архив может быть до 40 МБ. Скопируйте файлы на Мегадиск и соберите там");
  if (size > MEGA_QUOTA) throw new Error("Архив получится больше 2 ГБ");
  return begin(userId, { kind: "pack", place, name: title, total: files.reduce((sum, file) => sum + file.size, 0) || 1 }, async (job) => {
    job.folder = folder;
    const sources: ZipSource[] = files.map((file) => ({ path: file.path, size: file.size, open: () => counted(job, file.open()) }));
    if (place === "mega") await putMega(job, title, folder, size, packZip(sources));
    else await saveAgentBytes(userId, "disk", title, "application/zip", await gather(packZip(sources)), folder, job.stop.signal);
  });
}

export async function unpackFile(userId: string, place: Place, id: string, folder: string | null): Promise<FileJob> {
  const [file] = await collect(userId, place, [id]);
  if (!file || !/\.zip$/i.test(file.path)) throw new Error("Распаковать можно только ZIP");
  if (place === "disk" && file.size > DISK_ZIP * 2) throw new Error("Архив слишком большой для Диска. Скопируйте его на Мегадиск");
  const whole = place === "disk" || file.size <= AT_ONCE ? await gather(file.open()) : null;
  const read: ReadPart = (start, end) => whole ? (async function* () { yield whole.subarray(start, end + 1); })() : megaBytes(userId, id, { start, end });
  const entries = (await listZip(file.size, read)).map((entry) => ({ entry, way: safePath(entry.path) })).filter(({ entry, way }) => !entry.folder && way.length && way[0] !== "__MACOSX" && way.at(-1) !== ".DS_Store");
  // The Megadisk does not keep files without a single byte.
  const good = entries.filter(({ entry }) => entry.size > 0);
  if (!good.length) throw new Error("В архиве нет файлов");
  const total = good.reduce((sum, { entry }) => sum + entry.size, 0);
  if (total > (place === "disk" ? DISK_ZIP * 2 : MEGA_QUOTA)) throw new Error(place === "disk" ? "Файлов больше 80 МБ. Скопируйте архив на Мегадиск и распакуйте там" : "Файлов больше 2 ГБ");
  const title = entryName(file.path.replace(/\.zip$/i, "")).slice(0, 70).trim();
  return begin(userId, { kind: "unpack", place, name: file.path, total }, async (job) => {
    job.skipped = entries.length - good.length;
    if (place === "disk") {
      const sql = await getSql();
      const names = new Set((await sql<{ name: string }>`select name from disk_folders where user_id = ${userId}`).map((row) => row.name));
      const home = await createAgentFolder(userId, "disk", siblingName(title, names), null, job.stop.signal);
      job.folder = home.id;
      // Folders of the Disk have one level: the way stays in the name.
      for (const { entry, way } of good) {
        const name = entryName(way.slice(-3).join(" - ")).slice(-75).trim();
        await saveAgentBytes(userId, "disk", name, mimeByName(name), await gather(counted(job, openEntry(entry, read))), home.id, job.stop.signal);
      }
      return;
    }
    const home = await createMegaFolderForUser(userId, siblingName(title, await takenNames(userId, folder)), folder);
    job.folder = home.id;
    const made = new Map<string, string>([["", home.id]]);
    for (const { entry, way } of good) {
      let parent: string = home.id, key = "";
      for (const part of way.slice(0, -1)) {
        key += `${part}/`;
        const known = made.get(key);
        parent = known ?? (await createMegaFolderForUser(userId, siblingName(entryName(part), await takenNames(userId, parent)), parent)).id;
        made.set(key, parent);
      }
      await putMega(job, way.at(-1)!, parent, entry.size, counted(job, openEntry(entry, read)));
    }
  });
}

/** From the Disk of the AI to the Megadisk of the person. The first copy stays. */
export async function copyToMega(userId: string, ids: string[], folder: string | null): Promise<FileJob> {
  const files = (await collect(userId, "disk", ids)).filter((file) => file.size > 0);
  if (!files.length) throw new Error("Здесь нет файлов");
  return begin(userId, { kind: "copy", place: "mega", name: files.length === 1 ? files[0]!.path : `${files.length}`, total: files.reduce((sum, file) => sum + file.size, 0) }, async (job) => {
    job.folder = folder;
    const made = new Map<string, string>();
    for (const file of files) {
      const cut = file.path.indexOf("/");
      let parent = folder;
      if (cut > 0) {
        const room = file.path.slice(0, cut);
        parent = made.get(room) ?? (await createMegaFolderForUser(userId, siblingName(entryName(room), await takenNames(userId, folder)), folder)).id;
        made.set(room, parent);
      }
      await putMega(job, file.path.slice(cut + 1), parent, file.size, counted(job, file.open()));
    }
  });
}
