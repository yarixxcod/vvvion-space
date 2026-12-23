import { randomUUID } from "node:crypto";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSql, withTransaction, type Sql } from "@/lib/db";
import { publicFetch } from "@/lib/security/net-guard";
import { assertActive } from "@/lib/social/access";
import { isPremium } from "@/lib/social/premium";
import { configuredVvvionS3 } from "@/lib/storage/vvvion-s3.server";
import {
  assertVideoOptions, providerError, readVideoStatus, remoteVideoId, videoEndpoint, videoRequest, VIDEO_ACTIVE_LIMIT,
  type VideoAspect, type VideoInput, type VideoJob, type VideoModel, type VideoProtocol, type VideoResolution, type VideoStatus,
} from "./studio-core";

const MAX_BYTES = 64 * 1024 * 1024;
const GIVE_UP_MINUTES = 30;
const keyOf = (id: string) => `vvvion-studio/${id}.mp4`;

type ModelRow = {
  name: string; display_name: string; base_url: string; api_key: string;
  protocol: VideoProtocol; premium_only: boolean; daily_limit: number;
};
type JobRow = {
  id: string; user_id: string; model: string; prompt: string; seconds: number; aspect: VideoAspect; resolution: VideoResolution;
  status: VideoStatus; remote_id: string; video_url: string; stored: boolean; error: string; created_at: string;
};

export function videoSecret(row: Pick<ModelRow, "api_key" | "base_url">): string {
  const own = row.api_key.trim();
  if (own) return own;
  let host = "";
  try { host = new URL(row.base_url).hostname; } catch { return ""; }
  // The site's xAI key is only ever sent to xAI itself.
  return host === "api.x.ai" ? process.env.XAI_API_KEY?.trim() ?? "" : "";
}

async function modelRow(name: string): Promise<ModelRow | undefined> {
  const sql = await getSql();
  return (await sql<ModelRow>`
    select name, display_name, base_url, api_key, protocol, premium_only, daily_limit from video_models where name = ${name}`)[0];
}

export async function listVideoModels(): Promise<VideoModel[]> {
  const sql = await getSql();
  const rows = await sql<ModelRow>`
    select name, display_name, base_url, api_key, protocol, premium_only, daily_limit from video_models order by created_at, name`;
  return rows.filter((row) => videoSecret(row)).map((row) => ({
    name: row.name, displayName: row.display_name || row.name, protocol: row.protocol,
    premiumOnly: row.premium_only, dailyLimit: row.daily_limit,
  }));
}

const publicJob = (row: JobRow): VideoJob => ({
  id: row.id, model: row.model, prompt: row.prompt, seconds: row.seconds, aspect: row.aspect, resolution: row.resolution,
  status: row.status, error: row.error, createdAt: row.created_at,
});

export async function listVideoJobs(userId: string): Promise<VideoJob[]> {
  const sql = await getSql();
  const pending = await sql<{ id: string }>`
    select id from video_jobs where user_id = ${userId} and status in ('queued', 'running')`;
  // A restart of the server loses its watcher; opening Studio picks the job up again.
  await Promise.all(pending.map((row) => checkVideoJob(row.id).catch(() => undefined)));
  void removeOrphans().catch(() => undefined);
  const rows = await sql<JobRow>`
    select id, user_id, model, prompt, seconds, aspect, resolution, status, remote_id, video_url, stored, error, created_at::text as created_at
    from video_jobs where user_id = ${userId} order by created_at desc, id limit 60`;
  return rows.map(publicJob);
}

async function fail(sql: Sql, id: string, error: string) {
  await sql`update video_jobs set status = 'failed', error = ${error.slice(0, 200)} where id = ${id} and status in ('queued', 'running')`;
}

export async function createVideoJob(userId: string, input: VideoInput): Promise<{ id: string }> {
  const access = await assertActive(userId);
  const model = await modelRow(input.model);
  const secret = model ? videoSecret(model) : "";
  if (!model || !secret) throw new Error("Эта модель видео недоступна");
  assertVideoOptions(model.protocol, input);
  const admin = access.role === "admin";
  if (model.premium_only && !admin && !(await isPremium(userId))) throw new Error("Эта модель доступна с VVVion Premium");
  const id = randomUUID();
  await withTransaction(async (tx) => {
    // The account row serializes parallel requests, so the limits cannot be raced.
    await tx`select id from "user" where id = ${userId} for update`;
    const [count] = await tx<{ active: number; day: number }>`
      select count(*) filter (where status in ('queued', 'running'))::int as active,
        count(*) filter (where model = ${model.name} and status <> 'failed' and created_at > now() - interval '24 hours')::int as day
      from video_jobs where user_id = ${userId}`;
    if (count.active >= VIDEO_ACTIVE_LIMIT) throw new Error("Дождитесь готовности текущих видео");
    if (!admin && count.day >= model.daily_limit) throw new Error(`Лимит этой модели: ${model.daily_limit} видео за 24 часа`);
    await tx`insert into video_jobs (id, user_id, model, prompt, seconds, aspect, resolution)
      values (${id}, ${userId}, ${model.name}, ${input.prompt}, ${input.seconds}, ${input.aspect}, ${input.resolution})`;
  });
  const sql = await getSql();
  try {
    const { path, body } = videoRequest(model.protocol, input);
    const res = await fetch(videoEndpoint(model.base_url, path), {
      method: "POST",
      redirect: "error",
      headers: { authorization: `Bearer ${secret}`, ...(typeof body === "string" ? { "content-type": "application/json" } : {}) },
      body,
      signal: AbortSignal.timeout(60_000),
    });
    const payload: unknown = await res.json().catch(() => null);
    const remote = remoteVideoId(payload);
    if (!res.ok || !remote) {
      const reason = providerError(payload);
      console.warn("[studio] provider refused a job", res.status);
      await fail(sql, id, reason || "Модель не приняла запрос");
      return { id };
    }
    await sql`update video_jobs set status = 'running', remote_id = ${remote} where id = ${id}`;
    void watch(id);
  } catch {
    await fail(sql, id, "Модель видео не ответила");
  }
  return { id };
}

async function watch(id: string) {
  for (let i = 0; i < GIVE_UP_MINUTES * 10; i++) {
    await new Promise((resolve) => setTimeout(resolve, 6_000));
    try {
      if (await checkVideoJob(id)) return;
    } catch { /* The next step or the next visit retries. */ }
  }
}

/** Returns true once the job no longer needs attention. */
async function checkVideoJob(id: string): Promise<boolean> {
  const sql = await getSql();
  // A lease: the watcher and an open page never ask the provider or download twice.
  const [job] = await sql<JobRow & { late: boolean }>`
    update video_jobs set checked_at = now() where id = ${id} and status in ('queued', 'running') and checked_at < now() - interval '4 seconds'
    returning id, user_id, model, prompt, seconds, aspect, resolution, status, remote_id, video_url, stored, error, created_at::text as created_at,
      created_at < now() - (${GIVE_UP_MINUTES}::int * interval '1 minute') as late`;
  if (!job) {
    const [row] = await sql<{ status: VideoStatus }>`select status from video_jobs where id = ${id}`;
    return !row || row.status === "done" || row.status === "failed";
  }
  const model = await modelRow(job.model);
  const secret = model ? videoSecret(model) : "";
  if (job.late || !model || !secret) {
    await fail(sql, id, job.late ? "Модель не успела создать видео" : "Модель видео отключена");
    return true;
  }
  if (!job.remote_id) return false;
  const res = await fetch(videoEndpoint(model.base_url, `/videos/${encodeURIComponent(job.remote_id)}`), {
    headers: { authorization: `Bearer ${secret}` }, redirect: "error", signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok && (res.status >= 500 || res.status === 429)) return false;
  const payload: unknown = await res.json().catch(() => null);
  const state = readVideoStatus(payload);
  if (state.status === "failed" || (!res.ok && res.status !== 404)) {
    await fail(sql, id, state.error || providerError(payload) || "Модель не смогла создать видео");
    return true;
  }
  if (state.status === "running") return false;
  if (model.protocol === "xai" && !state.url) {
    await fail(sql, id, "Модель не вернула видео: возможно, сработала проверка содержания");
    return true;
  }
  await sql`update video_jobs set checked_at = now() + interval '3 minutes' where id = ${id}`;
  const stored = await store(sql, id, () => source(model, secret, job.remote_id, state.url)).catch(() => {
    console.warn("[studio] a finished video was not copied to storage");
    return false;
  });
  await sql`update video_jobs set status = 'done', video_url = ${state.url}, stored = ${stored} where id = ${id}`;
  return true;
}

/** xAI returns a temporary public link; the other format streams the file from the API itself. */
function source(model: ModelRow, secret: string, remote: string, url: string, range?: string | null): Promise<Response> {
  const headers: Record<string, string> = range ? { range } : {};
  return url
    ? publicFetch(url, { headers }, { timeoutMs: 120_000 })
    : fetch(videoEndpoint(model.base_url, `/videos/${encodeURIComponent(remote)}/content`), {
        headers: { ...headers, authorization: `Bearer ${secret}` }, signal: AbortSignal.timeout(120_000),
      });
}

async function store(sql: Sql, id: string, open: () => Promise<Response>): Promise<boolean> {
  const s3 = configuredVvvionS3();
  if (!s3) return false;
  const res = await open();
  if (!res.ok || !res.body) return false;
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) {
      await reader.cancel().catch(() => undefined);
      return false;
    }
    parts.push(value);
  }
  if (size < 1_000) return false;
  await sql`insert into video_objects (id) values (${id}) on conflict do nothing`;
  await s3.client.send(new PutObjectCommand({
    Bucket: s3.bucket, Key: keyOf(id), Body: Buffer.concat(parts, size), ContentLength: size, ContentType: "video/mp4", CacheControl: "private, no-store",
  }), { abortSignal: AbortSignal.timeout(120_000) });
  return true;
}

async function removeOrphans() {
  const s3 = configuredVvvionS3();
  if (!s3) return;
  const sql = await getSql();
  const rows = await sql<{ id: string }>`
    update video_objects set retry_at = now() + interval '30 minutes' where id in (
      select o.id from video_objects o where o.retry_at <= now() and not exists (select 1 from video_jobs j where j.id = o.id) limit 5
    ) returning id`;
  for (const { id } of rows) {
    await s3.client.send(new DeleteObjectCommand({ Bucket: s3.bucket, Key: keyOf(id) }), { abortSignal: AbortSignal.timeout(10_000) });
    await sql`delete from video_objects where id = ${id}`;
  }
}

export async function deleteVideoJob(userId: string, id: string) {
  const sql = await getSql();
  // An unfinished job keeps its row: deleting it would refund the daily limit of a paid request.
  const rows = await sql<{ id: string }>`
    delete from video_jobs where id = ${id} and user_id = ${userId} and
      (status = 'failed' or (status = 'done' and created_at < now() - interval '24 hours')) returning id`;
  if (!rows.length) throw new Error("Готовое видео можно удалить через сутки после создания");
  void removeOrphans().catch(() => undefined);
}

export async function videoFile(request: Request, userId: string, id: string): Promise<Response> {
  const none = (status: number, message: string) => Response.json({ message }, { status, headers: { "cache-control": "no-store" } });
  if (!/^[0-9a-f-]{36}$/.test(id)) return none(404, "Видео не найдено");
  const sql = await getSql();
  const [job] = await sql<JobRow>`select model, remote_id, video_url, stored, prompt from video_jobs where id = ${id} and user_id = ${userId} and status = 'done'`;
  if (!job) return none(404, "Видео не найдено");
  const asked = request.headers.get("range");
  const range = asked && /^bytes=\d{0,12}-\d{0,12}$/.test(asked) ? asked : null;
  const headers = new Headers({
    "content-type": "video/mp4", "accept-ranges": "bytes", "cache-control": "private, max-age=3600", "x-content-type-options": "nosniff",
    "content-disposition": `${new URL(request.url).searchParams.has("download") ? "attachment" : "inline"}; filename="vvvion-${id.slice(0, 8)}.mp4"`,
  });
  try {
    if (job.stored) {
      const s3 = configuredVvvionS3();
      if (!s3) return none(503, "Хранилище видео недоступно");
      const object = await s3.client.send(new GetObjectCommand({ Bucket: s3.bucket, Key: keyOf(id), ...(range ? { Range: range } : {}) }), { abortSignal: request.signal });
      if (!object.Body) return none(502, "Видео не загрузилось");
      if (object.ContentLength != null) headers.set("content-length", String(object.ContentLength));
      if (object.ContentRange) headers.set("content-range", object.ContentRange);
      return new Response(object.Body.transformToWebStream() as ReadableStream<Uint8Array>, { status: object.ContentRange ? 206 : 200, headers });
    }
    const model = await modelRow(job.model);
    const secret = model ? videoSecret(model) : "";
    if (!model || (!job.video_url && !secret)) return none(410, "Видео больше недоступно");
    const res = await source(model, secret, job.remote_id, job.video_url, range);
    if (!res.ok || !res.body) return none(410, "Срок хранения видео у модели истёк");
    for (const name of ["content-length", "content-range"]) {
      const value = res.headers.get(name);
      if (value) headers.set(name, value);
    }
    return new Response(res.body, { status: res.status === 206 ? 206 : 200, headers });
  } catch {
    return none(502, "Видео не загрузилось");
  }
}
