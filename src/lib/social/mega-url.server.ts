import { getSql } from "@/lib/db";
import { publicFetch } from "@/lib/security/net-guard";
import { beginMegaUpload, cancelMegaUpload, finishMegaUpload, writeMegaChunk } from "./mega";
import { MEGA_CHUNK, MEGA_QUOTA, siblingName } from "./mega-plan";
import { isPageInstead, nameFromAnswer, sizeFromAnswer, type MegaUrlJob } from "./mega-url-core";

const ACTIVE = 2;
const RETRIES = 5;
const KEEP_MS = 10 * 60_000;
type Job = MegaUrlJob & { userId: string; stop: AbortController; ended: number };
/** Lives in the memory of the site: a restart ends the download, and its unfinished part is swept like any other. */
const jobs = new Map<string, Job>();

/** The address is checked on every hop (no local or private networks) by `publicFetch`. */
const ask = (url: string, from: number, tag: string | null, signal: AbortSignal, trustHosts: readonly string[]) => publicFetch(url, {
  signal, headers: { accept: "*/*", "accept-encoding": "identity", "user-agent": "Mozilla/5.0 (compatible; VVVionDisk/1.0; +https://vvvion.space)", range: `bytes=${from}-`, ...(from && tag ? { "if-range": tag } : {}) },
}, { hops: 6, timeoutMs: 45_000, trustHosts });

export function listUrlJobs(userId: string): MegaUrlJob[] {
  const now = Date.now();
  for (const [id, job] of jobs) if (job.ended && now - job.ended > KEEP_MS) jobs.delete(id);
  return [...jobs.values()].filter((job) => job.userId === userId).map(({ id, name, size, done, state, error }) => ({ id, name, size, done, state, error }));
}

export function stopUrlJob(userId: string, id: string) {
  const job = jobs.get(id);
  if (!job || job.userId !== userId) return;
  if (job.state === "run") job.stop.abort();
  else jobs.delete(id);
}

export async function startUrlJob(userId: string, url: string, folder: string | null, trust: readonly string[] = []): Promise<void> {
  if ([...jobs.values()].filter((job) => job.userId === userId && job.state === "run").length >= ACTIVE) throw new Error(`Одновременно можно качать ${ACTIVE} файла`);
  const stop = new AbortController();
  // Taken before the first wait, so quick repeated clicks cannot pass the limit together.
  const slot = crypto.randomUUID();
  const job: Job = { id: slot, userId, name: new URL(url).hostname, size: 0, done: 0, state: "run", error: "", stop, ended: 0 };
  jobs.set(slot, job);
  try {
    const answer = await ask(url, 0, null, stop.signal, trust);
    try {
      if (answer.status !== 200 && answer.status !== 206) throw new Error(`Сервер ответил ошибкой ${answer.status}`);
      const found = nameFromAnswer(answer.headers, url);
      if (isPageInstead(answer.headers, found)) throw new Error("По ссылке открывается страница, а не файл");
      if (!/^(?:|identity)$/i.test(answer.headers.get("content-encoding") ?? "")) throw new Error("Сервер отдаёт файл в сжатом виде, так его не сохранить");
      const size = sizeFromAnswer(answer.status, answer.headers);
      if (!size) throw new Error("Сервер не сообщил размер файла");
      if (size > MEGA_QUOTA) throw new Error("Файл больше 2 ГБ");
      const sql = await getSql();
      const near = await sql<{ name: string }>`select name from mega_entries where user_id = ${userId} and coalesce(parent_id, '') = ${folder ?? ""} and status in ('ok', 'up')`;
      const name = siblingName(found, new Set(near.map((row) => row.name)));
      job.name = name;
      job.size = size;
      const file = await beginMegaUpload(userId, name, folder, (answer.headers.get("content-type") ?? "").split(";")[0]!.trim(), size);
      void copy(job, file, url, answer, trust).catch(() => undefined);
    } catch (error) {
      await answer.body?.cancel().catch(() => undefined);
      throw error;
    }
  } catch (error) {
    jobs.delete(slot);
    throw error instanceof Error && error.name !== "AbortError" ? error : new Error("Загрузка отменена");
  }
}

async function copy(job: Job, file: string, url: string, first: Response, trust: readonly string[]) {
  const tag = first.headers.get("etag") ?? first.headers.get("last-modified");
  const buffer = Buffer.allocUnsafe(MEGA_CHUNK);
  let held = 0;
  let sent = 0;
  let answer: Response | null = first;
  const flush = async () => { if (!held) return; await writeMegaChunk(job.userId, file, sent, new Uint8Array(buffer.subarray(0, held))); sent += held; held = 0; job.done = sent; };
  try {
    for (let tries = 0; sent + held < job.size;) {
      const before = sent + held;
      const reader: ReadableStreamDefaultReader<Uint8Array> | undefined = answer?.body?.getReader();
      let broken: unknown = null;
      try {
        for (;;) {
          job.stop.signal.throwIfAborted();
          const part = await reader?.read();
          if (!part || part.done) break;
          if (sent + held + part.value.byteLength > job.size) throw new Error("Сервер прислал больше, чем обещал");
          for (let at = 0; at < part.value.byteLength;) {
            const take = Math.min(MEGA_CHUNK - held, part.value.byteLength - at);
            buffer.set(part.value.subarray(at, at + take), held);
            held += take;
            at += take;
            if (held === MEGA_CHUNK) await flush();
          }
        }
      } catch (error) { broken = error; } finally { await reader?.cancel().catch(() => undefined); }
      job.stop.signal.throwIfAborted();
      if (sent + held >= job.size) break;
      // Our own disk or a wrong size cannot be cured by asking the source again.
      if (broken instanceof Error && /Диск|мегадиск|обещал|Загрузка прервана/.test(broken.message)) throw broken;
      tries = sent + held > before ? 1 : tries + 1;
      if (tries > RETRIES) throw new Error("Связь с сервером обрывается");
      await new Promise((resolve) => setTimeout(resolve, 1_500 * tries));
      answer = await ask(url, sent + held, tag, job.stop.signal, trust).catch(() => null);
      job.stop.signal.throwIfAborted();
      if (answer && answer.status !== 206) { await answer.body?.cancel().catch(() => undefined); if (answer.status === 200) throw new Error("Связь оборвалась, а сервер не умеет продолжать загрузку"); answer = null; }
    }
    await flush();
    await finishMegaUpload(job.userId, file);
    job.state = "ok";
  } catch (error) {
    await cancelMegaUpload(job.userId, file).catch(() => undefined);
    if (job.stop.signal.aborted) { jobs.delete(job.id); return; }
    job.state = "error";
    job.error = error instanceof Error && /[а-яё]/i.test(error.message) ? error.message : "Файл не докачался";
  } finally {
    job.ended = Date.now();
  }
}
