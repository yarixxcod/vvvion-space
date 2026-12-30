import { randomUUID } from "node:crypto";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSql, withTransaction, type Sql } from "@/lib/db";
import { publicFetch } from "@/lib/security/net-guard";
import { assertActive } from "@/lib/social/access";
import { isPremium } from "@/lib/social/premium";
import { configuredVvvionS3 } from "@/lib/storage/vvvion-s3.server";
import {
  assertVideoOptions, BOARD_MAX, pollPath, providerError, readVideoStatus, remoteVideo, scenesOf, videoCaps, videoEndpoint, videoHeaders, videoRequest, VIDEO_ACTIVE_LIMIT,
  type VideoAspect, type VideoInput, type VideoJob, type VideoMode, type VideoModel, type VideoProtocol, type VideoResolution, type VideoSource, type VideoSpec, type VideoStatus,
} from "./studio-core";
import { CLIP_MAX, clipCover, clipKey, clipLink, clipLinkOk, frameFile, frameLink, joinClips, lastFrameOf, storedClip } from "./studio-media.server";

const GIVE_UP_MINUTES = 40;
const ID = /^[0-9a-f-]{36}$/;

type ModelRow = {
  name: string; display_name: string; base_url: string; api_key: string; protocol: VideoProtocol; premium_only: boolean; daily_limit: number;
  image_model: string; caps: VideoSpec["caps"] | null; enabled: boolean;
};
type Kept = { presets?: string[]; negative?: string; seed?: number | null; audio?: boolean };
type JobRow = {
  id: string; user_id: string; model: string; prompt: string; seconds: number; aspect: VideoAspect; resolution: VideoResolution;
  status: VideoStatus; remote_id: string; video_url: string; stored: boolean; error: string; created_at: string;
  mode: VideoMode; options: Kept | null; source_id: string | null; poll_url: string; result_url: string; starred: boolean; origin: string; after_id: string | null; board: string; input: VideoInput | null;
};
const JOB = `id, user_id, model, prompt, seconds, aspect, resolution, status, remote_id, video_url, stored, error, created_at::text as created_at,
  mode, options, source_id, poll_url, result_url, starred, origin, after_id, board, input`;
const refuse: (message: string) => never = (message) => { throw new Error(message); };

export function videoSecret(row: Pick<ModelRow, "api_key" | "base_url">): string {
  const own = row.api_key.trim();
  if (own) return own;
  let host = "";
  try { host = new URL(row.base_url).hostname; } catch { return ""; }
  // The site's xAI key is only ever sent to xAI itself.
  return host === "api.x.ai" || host === "api.grok.com" ? process.env.XAI_API_KEY?.trim() ?? "" : "";
}
const specOf = (row: ModelRow): VideoSpec => ({ name: row.name, protocol: row.protocol, imageModel: row.image_model, caps: row.caps ?? {} });

async function modelRow(name: string): Promise<ModelRow | undefined> {
  const sql = await getSql();
  return (await sql<ModelRow>`
    select name, display_name, base_url, api_key, protocol, premium_only, daily_limit, image_model, caps, enabled from video_models where name = ${name}`)[0];
}

export async function listVideoModels(): Promise<VideoModel[]> {
  const sql = await getSql();
  const rows = await sql<ModelRow>`
    select name, display_name, base_url, api_key, protocol, premium_only, daily_limit, image_model, caps, enabled from video_models where enabled order by created_at, name`;
  return rows.filter((row) => videoSecret(row)).map((row) => ({
    name: row.name, displayName: row.display_name || row.name, protocol: row.protocol, premiumOnly: row.premium_only, dailyLimit: row.daily_limit, caps: videoCaps(specOf(row)),
  }));
}

const publicJob = (row: JobRow): VideoJob => ({
  id: row.id, model: row.model, prompt: row.prompt, seconds: row.seconds, aspect: row.aspect, resolution: row.resolution, status: row.status, error: row.error, createdAt: row.created_at,
  mode: row.mode, presets: row.options?.presets ?? [], negative: row.options?.negative ?? "", seed: row.options?.seed ?? null, audio: row.options?.audio !== false,
  starred: row.starred, sourceId: row.source_id, board: row.board, waits: row.after_id !== null, origin: row.origin,
});

export async function listVideoJobs(userId: string, limit = 80, origin = ""): Promise<VideoJob[]> {
  const sql = await getSql();
  const pending = await sql<{ id: string }>`select id from video_jobs where user_id = ${userId} and status in ('queued', 'running')`;
  // A restart of the server loses its watcher; opening Studio picks the job up again.
  await Promise.all(pending.map((row) => checkVideoJob(row.id).catch(() => undefined)));
  void removeOrphans().catch(() => undefined);
  const rows = await sql.query<JobRow>(`select ${JOB} from video_jobs where user_id = $1 and ($3 = '' or origin = $3) order by created_at desc, id limit $2`, [userId, limit, origin]);
  return rows.map(publicJob);
}
export async function readVideoJob(userId: string, id: string): Promise<VideoJob | null> {
  if (!ID.test(id)) return null;
  await checkVideoJob(id).catch(() => undefined);
  const sql = await getSql();
  const [row] = await sql.query<JobRow>(`select ${JOB} from video_jobs where id = $1 and user_id = $2`, [id, userId]);
  return row ? publicJob(row) : null;
}

async function fail(sql: Sql, id: string, error: string) {
  await sql`update video_jobs set status = 'failed', error = ${error.slice(0, 200)}, input = null where id = ${id} and status in ('queued', 'running')`;
  // The scenes after a broken one would begin from nothing.
  await sql`
    with recursive chain as (select id from video_jobs where after_id = ${id} union select j.id from video_jobs j join chain c on j.after_id = c.id)
    update video_jobs set status = 'failed', error = 'Предыдущая сцена не получилась', after_id = null, input = null where id in (select id from chain) and status = 'queued'`;
}

/** Whether this person may use the model now, with the limits held till the rows are written. */
async function admit(userId: string, input: VideoInput, many: number) {
  const access = await assertActive(userId);
  const model = await modelRow(input.model);
  const secret = model ? videoSecret(model) : "";
  if (!model || !secret || !model.enabled) return refuse("Эта модель видео недоступна");
  assertVideoOptions(specOf(model), input);
  const admin = access.role === "admin";
  if (model.premium_only && !admin && !(await isPremium(userId))) refuse("Эта модель доступна с VVVion Premium");
  const check = async (tx: Sql) => {
    // The account row serializes parallel requests, so the limits cannot be raced.
    await tx`select id from "user" where id = ${userId} for update`;
    const [count] = await tx<{ active: number; day: number }>`
      select count(*) filter (where status in ('queued', 'running') and after_id is null)::int as active,
        count(*) filter (where model = ${model.name} and status <> 'failed' and mode <> 'join' and created_at > now() - interval '24 hours')::int as day
      from video_jobs where user_id = ${userId}`;
    if (count.active >= VIDEO_ACTIVE_LIMIT) refuse("Дождитесь готовности текущих видео");
    if (!admin && count.day + many > model.daily_limit) refuse(many > 1 ? `Лимит этой модели: ${model.daily_limit} видео за 24 часа, осталось ${Math.max(0, model.daily_limit - count.day)}` : `Лимит этой модели: ${model.daily_limit} видео за 24 часа`);
  };
  return { model, check };
}
const kept = (input: VideoInput) => JSON.stringify({ presets: input.presets, negative: input.negative, seed: input.seed, audio: input.audio });

export async function createVideoJob(userId: string, input: VideoInput, origin: "site" | "app" | "api" = "site"): Promise<{ id: string }> {
  const { model, check } = await admit(userId, input, 1);
  const id = randomUUID();
  await withTransaction(async (tx) => {
    if (input.source) await sourceOf(userId, input.source, model, tx);
    await check(tx);
    await tx`insert into video_jobs (id, user_id, model, prompt, seconds, aspect, resolution, mode, options, source_id, origin)
      values (${id}, ${userId}, ${model.name}, ${input.prompt}, ${input.seconds}, ${input.aspect}, ${input.resolution}, ${input.mode}, ${kept(input)}::jsonb, ${input.source || null}, ${origin})`;
  });
  await submit(id, userId, model, input);
  return { id };
}

/** A storyboard: scenes made one after another. Linked scenes begin with the last frame of the one before. */
export async function createBoard(userId: string, base: VideoInput, scenes: string[], linked: boolean, origin: "site" | "app" | "api" = "site"): Promise<{ board: string; ids: string[] }> {
  const list = scenes.map((text) => text.trim()).filter((text) => text.length >= 3).slice(0, BOARD_MAX);
  if (list.length < 2) refuse("В раскадровке нужны хотя бы две сцены");
  const start: VideoInput = { ...base, prompt: list[0], mode: "create", source: "" };
  const { model, check } = await admit(userId, start, list.length);
  const caps = videoCaps(specOf(model));
  if (linked && !caps.first) refuse("Эта модель не берёт первый кадр, сцены не связать");
  const board = randomUUID(), ids = list.map(() => randomUUID());
  await withTransaction(async (tx) => {
    await check(tx);
    for (const [index, prompt] of list.entries()) {
      // The pictures are for the first scene; samples of a face or a thing go to every one.
      const own: VideoInput = index === 0 ? start : { ...start, prompt, image: "", last: "", refs: linked ? [] : start.refs };
      await tx`insert into video_jobs (id, user_id, model, prompt, seconds, aspect, resolution, options, origin, board, after_id, input, created_at)
        values (${ids[index]}, ${userId}, ${model.name}, ${prompt}, ${start.seconds}, ${start.aspect}, ${start.resolution}, ${kept(own)}::jsonb, ${origin}, ${board},
          ${index === 0 ? null : ids[index - 1]}, ${index === 0 ? null : JSON.stringify({ ...own, linked })}::jsonb, now() + ${index} * interval '1 millisecond')`;
    }
  });
  await submit(ids[0], userId, model, start);
  return { board, ids };
}

async function startNext(doneId: string) {
  const sql = await getSql();
  const [next] = await sql.query<JobRow>(
    `update video_jobs set after_id = null, started_at = now(), checked_at = now() where after_id = $1 and status = 'queued' returning ${JOB}`, [doneId]);
  if (!next) return;
  const model = await modelRow(next.model), saved = next.input as (VideoInput & { linked?: boolean }) | null;
  await sql`update video_jobs set input = null where id = ${next.id}`;
  if (!model || !videoSecret(model) || !saved) { await fail(sql, next.id, "Модель видео отключена"); return; }
  let image = "";
  if (saved.linked) {
    const clip = await clipBytes(doneId).catch(() => null);
    image = (clip && await lastFrameOf(clip).catch(() => null)) || "";
    if (!image) { await fail(sql, next.id, "Не удалось взять последний кадр предыдущей сцены"); return; }
  }
  await submit(next.id, next.user_id, model, { ...saved, image });
}

async function clipBytes(id: string): Promise<Buffer | null> {
  const sql = await getSql();
  const [job] = await sql.query<JobRow>(`select ${JOB} from video_jobs where id = $1 and status = 'done'`, [id]);
  if (!job) return null;
  if (job.stored) return storedClip(id);
  const model = await modelRow(job.model), secret = model ? videoSecret(model) : "";
  if (!model) return null;
  return readAll(await openRemote(model, secret, job.remote_id, job.video_url));
}
async function readAll(res: Response): Promise<Buffer | null> {
  if (!res.ok || !res.body) return null;
  const reader = res.body.getReader(), parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > CLIP_MAX) { await reader.cancel().catch(() => undefined); return null; }
    parts.push(value);
  }
  return size < 1_000 ? null : Buffer.concat(parts, size);
}

/** The last frame of a finished clip: any model goes on from it. */
export async function videoLastFrame(userId: string, id: string): Promise<string> {
  const sql = await getSql();
  const [mine] = ID.test(id) ? await sql`select id from video_jobs where id = ${id} and user_id = ${userId} and status = 'done'` : [];
  if (!mine) refuse("Видео не найдено");
  const clip = await clipBytes(id).catch(() => null);
  return (clip && await lastFrameOf(clip).catch(() => null)) || refuse("Последний кадр не удалось взять");
}

async function sourceOf(userId: string, id: string, model: ModelRow, sql?: Sql): Promise<VideoSource> {
  const client = sql ?? await getSql();
  const [job] = await client.query<JobRow>(`select ${JOB} from video_jobs where id = $1 and user_id = $2 and status = 'done'`, [id, userId]);
  if (!job) return refuse("Исходное видео не найдено");
  // These gateways know a clip only by their own number.
  if (model.protocol === "openai") {
    const from = await modelRow(job.model);
    if (from?.protocol !== "openai" || from.base_url !== model.base_url || !job.remote_id) refuse("Эта модель меняет только видео, созданные ею самой");
  } else if (!job.stored && !job.video_url) refuse("Файл этого видео больше недоступен");
  return { remoteId: job.remote_id, url: job.stored ? clipLink(id) : job.video_url };
}

async function submit(id: string, userId: string, model: ModelRow, input: VideoInput) {
  const sql = await getSql(), secret = videoSecret(model);
  try {
    const source = input.source ? await sourceOf(userId, input.source, model) : undefined;
    let ready = input;
    if (model.protocol === "kling" || model.protocol === "higgsfield" || model.protocol === "replicate")
      ready = { ...input, image: input.image && frameLink(input.image), last: input.last && frameLink(input.last), refs: input.refs.map(frameLink) };
    if (model.protocol === "openai" && input.image.startsWith("https://")) {
      const res = await publicFetch(input.image, {}, { timeoutMs: 20_000 });
      const mime = (res.headers.get("content-type") ?? "").split(";")[0], bytes = Buffer.from(await res.arrayBuffer());
      if (!res.ok || !/^image\/(png|jpeg|webp)$/.test(mime) || bytes.length > 8_000_000) { await fail(sql, id, "Картинка по адресу не открылась"); return; }
      ready = { ...input, image: `data:${mime};base64,${bytes.toString("base64")}` };
    }
    const { path, body } = videoRequest(specOf(model), ready, source);
    const res = await fetch(videoEndpoint(model.base_url, path), {
      method: "POST", redirect: "error", body, signal: AbortSignal.timeout(90_000),
      headers: { ...videoHeaders(model.protocol, secret, true), ...(typeof body === "string" ? { "content-type": "application/json" } : {}) },
    });
    const payload: unknown = await res.json().catch(() => null);
    const remote = remoteVideo(payload);
    if (!res.ok || !remote.id) {
      console.warn("[studio] provider refused a job", model.protocol, res.status);
      await fail(sql, id, providerError(payload) || (res.status === 401 || res.status === 403 ? "Модель не приняла ключ. Сообщите администратору" : "Модель не приняла запрос"));
      return;
    }
    // The gateway may name where to ask; the key goes only to the host it belongs to.
    const near = (link: string) => { try { return link && new URL(link).host === new URL(model.base_url).host ? link : ""; } catch { return ""; } };
    await sql`update video_jobs set status = 'running', remote_id = ${remote.id}, poll_url = ${near(remote.poll)}, result_url = ${near(remote.result)}, started_at = now() where id = ${id}`;
    void watch(id);
  } catch (error) {
    await fail(sql, id, error instanceof Error && /^[А-ЯЁ]/.test(error.message) ? error.message : "Модель видео не ответила");
  }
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
  const [job] = await sql.query<JobRow & { late: boolean }>(
    `update video_jobs set checked_at = now() where id = $1 and status in ('queued', 'running') and after_id is null and checked_at < now() - interval '4 seconds'
     returning ${JOB}, started_at < now() - ($2::int * interval '1 minute') as late`, [id, GIVE_UP_MINUTES]);
  if (!job) {
    const [row] = await sql<{ status: VideoStatus; after_id: string | null }>`select status, after_id from video_jobs where id = ${id}`;
    if (row?.after_id) {
      // The server restarted between two scenes: the next one is started from here.
      const [before] = await sql<{ status: VideoStatus }>`select status from video_jobs where id = ${row.after_id}`;
      if (!before || before.status === "failed") await fail(sql, id, "Предыдущая сцена не получилась");
      else if (before.status === "done") await startNext(row.after_id);
    }
    return !row || row.status === "done" || row.status === "failed";
  }
  const model = await modelRow(job.model);
  const secret = model ? videoSecret(model) : "";
  if (job.late || !model || !secret) {
    await fail(sql, id, job.late ? "Модель не успела создать видео" : "Модель видео отключена");
    return true;
  }
  if (!job.remote_id) return false;
  const headers = videoHeaders(model.protocol, secret);
  const ask = (address: string) => fetch(address, { headers, redirect: "error", signal: AbortSignal.timeout(20_000) });
  const res = await ask(job.poll_url || videoEndpoint(model.base_url, pollPath(model.protocol, job.remote_id)));
  if (!res.ok && (res.status >= 500 || res.status === 429)) return false;
  const payload: unknown = await res.json().catch(() => null);
  let state = readVideoStatus(payload);
  if (state.status === "failed" || (!res.ok && res.status !== 404)) {
    await fail(sql, id, state.error || providerError(payload) || "Модель не смогла создать видео");
    return true;
  }
  if (state.status === "running") return false;
  if (!state.url && job.result_url) {
    const made = await ask(job.result_url);
    const answer: unknown = await made.json().catch(() => null);
    if (made.status >= 500 || made.status === 429) return false;
    if (!made.ok) { await fail(sql, id, providerError(answer) || "Модель не смогла создать видео"); return true; }
    state = { ...readVideoStatus({ ...(answer as object), status: "done" }), status: "done" };
  }
  if (model.protocol !== "openai" && !state.url) {
    await fail(sql, id, "Модель не вернула видео: возможно, сработала проверка содержания");
    return true;
  }
  await sql`update video_jobs set checked_at = now() + interval '4 minutes' where id = ${id}`;
  const stored = await store(sql, id, async () => readAll(await openRemote(model, secret, job.remote_id, state.url))).catch(() => {
    console.warn("[studio] a finished video was not copied to storage");
    return false;
  });
  await sql`update video_jobs set status = 'done', video_url = ${state.url}, stored = ${stored} where id = ${id}`;
  const [more] = await sql<{ id: string }>`select id from video_jobs where after_id = ${id} limit 1`;
  if (more) void startNext(id).catch(() => console.warn("[studio] the next scene did not start"));
  else void import("@/lib/social/push.server").then((mod) => mod.pushNotice(job.user_id, "ai", {
    id: `video:${id}`, title: job.board ? "Все сцены готовы" : "Видео готово", body: job.prompt.slice(0, 120), url: "/studio",
  })).catch(() => undefined);
  return true;
}

/** Most gateways return a temporary public link; the format of OpenAI streams the file from the API itself. */
function openRemote(model: ModelRow, secret: string, remote: string, url: string, range?: string | null): Promise<Response> {
  const headers: Record<string, string> = range ? { range } : {};
  return url
    ? publicFetch(url, { headers }, { timeoutMs: 120_000 })
    : fetch(videoEndpoint(model.base_url, `/videos/${encodeURIComponent(remote)}/content`), {
        headers: { ...headers, ...videoHeaders(model.protocol, secret) }, signal: AbortSignal.timeout(120_000),
      });
}

async function store(sql: Sql, id: string, open: () => Promise<Buffer | null>): Promise<boolean> {
  const s3 = configuredVvvionS3();
  if (!s3) return false;
  const bytes = await open();
  if (!bytes) return false;
  await sql`insert into video_objects (id) values (${id}) on conflict do nothing`;
  await s3.client.send(new PutObjectCommand({
    Bucket: s3.bucket, Key: clipKey(id), Body: bytes, ContentLength: bytes.length, ContentType: "video/mp4", CacheControl: "private, no-store",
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
    await s3.client.send(new DeleteObjectCommand({ Bucket: s3.bucket, Key: clipKey(id) }), { abortSignal: AbortSignal.timeout(10_000) });
    await sql`delete from video_objects where id = ${id}`;
  }
}

/** Several finished clips of one shape in one file. Nothing is asked of a model, so it costs no limit. */
export async function joinVideos(userId: string, ids: string[]): Promise<{ id: string }> {
  await assertActive(userId);
  const { allowPush } = await import("@/lib/social/push.server");
  if (!allowPush(`studio-join:${userId}`, 10, 60 * 60_000)) refuse("Слишком много склеек подряд. Подождите час");
  if (ids.length < 2 || ids.length > BOARD_MAX || ids.some((id) => !ID.test(id))) refuse(`Выберите от 2 до ${BOARD_MAX} видео`);
  if (!configuredVvvionS3()) refuse("Хранилище видео недоступно");
  const sql = await getSql();
  const rows = await sql.query<JobRow>(`select ${JOB} from video_jobs where user_id = $1 and id = any($2::text[]) and status = 'done'`, [userId, ids]);
  const list = ids.map((id) => rows.find((row) => row.id === id) ?? refuse("Одно из видео не найдено"));
  if (new Set(list.map((row) => `${row.model}:${row.aspect}:${row.resolution}`)).size > 1) refuse("Склеить можно видео одной модели, одного формата и качества");
  const clips: Buffer[] = [];
  for (const row of list) clips.push(await clipBytes(row.id).catch(() => null) ?? refuse("Файл одного из видео больше недоступен"));
  const whole = await joinClips(clips) ?? refuse("Эти видео не склеились: у них разное кодирование");
  const id = randomUUID();
  if (!(await store(sql, id, async () => whole))) refuse("Хранилище видео недоступно");
  await sql`insert into video_jobs (id, user_id, model, prompt, seconds, aspect, resolution, mode, status, stored, options)
    values (${id}, ${userId}, ${list[0].model}, ${list.map((row) => row.prompt).join(" → ").slice(0, 2_000)}, ${list.reduce((sum, row) => sum + row.seconds, 0)}, ${list[0].aspect}, ${list[0].resolution}, 'join', 'done', true, '{}'::jsonb)`;
  return { id };
}

export async function starVideo(userId: string, id: string, on: boolean) {
  const sql = await getSql();
  await sql`update video_jobs set starred = ${on} where id = ${id} and user_id = ${userId}`;
}

export async function deleteVideoJob(userId: string, id: string) {
  const sql = await getSql();
  // An unfinished job keeps its row: deleting it would refund the daily limit of a paid request. A scene that has not begun is free.
  const rows = await sql<{ id: string }>`
    delete from video_jobs where id = ${id} and user_id = ${userId} and
      (status = 'failed' or after_id is not null or mode = 'join' or (status = 'done' and created_at < now() - interval '24 hours')) returning id`;
  if (!rows.length) refuse("Готовое видео можно удалить через сутки после создания");
  await fail(sql, id, "");
  void removeOrphans().catch(() => undefined);
}

/** One question to the first model that answers. [read] gives null when the answer is of no use. */
async function askHelper<T>(userId: string, system: string, text: string, size: number, read: (answer: string) => T | null): Promise<T> {
  await assertActive(userId);
  const { allowPush } = await import("@/lib/social/push.server");
  if (!allowPush(`studio-words:${userId}`, 20, 10 * 60_000)) refuse("Слишком часто. Подождите пару минут");
  const [{ readPublicModels }, { runUpstream }, { textOfCompletion }] = await Promise.all([import("@/lib/social/admin"), import("@/lib/api/upstream.server"), import("@/lib/api/openai-wire")]);
  const models = (await readPublicModels()).filter((item) => item.premiumOnly !== true).slice(0, 3);
  for (const model of models) {
    const result = await runUpstream(model.name, {
      stream: false, max_tokens: size, temperature: 0.7,
      messages: [
        { role: "system", content: system },
        { role: "user", content: text.slice(0, 2_000) },
      ],
    }, AbortSignal.timeout(25_000), userId).catch(() => null);
    if (!result?.ok) continue;
    const answer = read(textOfCompletion(await result.response.json().catch(() => null)));
    if (answer !== null) return answer;
  }
  return refuse("Помощник не ответил. Попробуйте ещё раз");
}

/** The words of a person become the words of a director. */
export const improvePrompt = (userId: string, text: string) => askHelper(userId,
  "Ты режиссёр. Перепиши идею как описание одного короткого видеокадра: кто или что в кадре, действие, место, свет, движение камеры, детали. Сохрани смысл, имена и язык автора. От 40 до 90 слов, одним абзацем, без заголовков, кавычек и пояснений.",
  text, 500, (answer) => {
    const words = answer.replace(/<think>[\s\S]*?<\/think>/g, "").replace(/\s+/g, " ").trim().replace(/^["«]|["»]$/g, "");
    return words.length > 20 ? words.slice(0, 2_000) : null;
  });

/** A whole story becomes a storyboard: every scene is described so that a model that sees only it draws the same people and places. */
export const splitIdea = (userId: string, text: string) => askHelper(userId,
  "Ты режиссёр. Разложи историю на короткие видеосцены по порядку: от 3 до 6. Каждая сцена на своей строке, 25–50 слов: кто в кадре, что делает, где, какой свет, как движется камера. Внешность героев и место повторяй в каждой сцене одинаковыми словами: модель видит только одну сцену. Сохрани смысл, имена и язык автора. Без номеров, заголовков и пояснений.",
  text, 1_400, (answer) => { const scenes = scenesOf(answer); return scenes.length >= 2 ? scenes : null; });

export async function videoFile(request: Request, userId: string | null, id: string): Promise<Response> {
  const none = (status: number, message: string) => Response.json({ message }, { status, headers: { "cache-control": "no-store" } });
  const query = new URL(request.url).searchParams;
  if (id.startsWith("frame-")) return frameFile(id) ?? none(404, "Кадр не найден");
  if (!ID.test(id)) return none(404, "Видео не найдено");
  if (!userId && !clipLinkOk(id, query)) return none(401, "Войдите в аккаунт");
  const sql = await getSql();
  const [job] = await sql<JobRow>`select model, remote_id, video_url, stored, prompt from video_jobs where id = ${id} and (${userId}::text is null or user_id = ${userId}) and status = 'done'`;
  if (!job) return none(404, "Видео не найдено");
  if (query.has("cover")) {
    const cover = await clipCover(id, () => clipBytes(id)).catch(() => null);
    return cover ? new Response(new Uint8Array(cover), { headers: { "content-type": "image/jpeg", "content-length": String(cover.length), "cache-control": "private, max-age=604800, immutable", "x-content-type-options": "nosniff" } }) : none(404, "Обложки нет");
  }
  const asked = request.headers.get("range");
  const range = asked && /^bytes=\d{0,12}-\d{0,12}$/.test(asked) ? asked : null;
  const headers = new Headers({
    "content-type": "video/mp4", "accept-ranges": "bytes", "cache-control": "private, max-age=3600", "x-content-type-options": "nosniff",
    "content-disposition": `${query.has("download") ? "attachment" : "inline"}; filename="vvvion-${id.slice(0, 8)}.mp4"`,
  });
  try {
    if (job.stored) {
      const s3 = configuredVvvionS3();
      if (!s3) return none(503, "Хранилище видео недоступно");
      const object = await s3.client.send(new GetObjectCommand({ Bucket: s3.bucket, Key: clipKey(id), ...(range ? { Range: range } : {}) }), { abortSignal: request.signal });
      if (!object.Body) return none(502, "Видео не загрузилось");
      if (object.ContentLength != null) headers.set("content-length", String(object.ContentLength));
      if (object.ContentRange) headers.set("content-range", object.ContentRange);
      return new Response(object.Body.transformToWebStream() as ReadableStream<Uint8Array>, { status: object.ContentRange ? 206 : 200, headers });
    }
    const model = await modelRow(job.model);
    const secret = model ? videoSecret(model) : "";
    if (!model || (!job.video_url && !secret)) return none(410, "Видео больше недоступно");
    const res = await openRemote(model, secret, job.remote_id, job.video_url, range);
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
