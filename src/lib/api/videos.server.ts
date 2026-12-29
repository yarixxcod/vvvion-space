import { readApiBody } from "@/lib/api/body";
import { corsHeaders, withCors } from "@/lib/api/cors";
import { guardRequest, type GuardOk } from "@/lib/api/guard.server";
import { apiError, apiJson, methodNotAllowed } from "@/lib/api/http";
import { apiVideoInput, sourceId, videoId, videoObject } from "@/lib/api/video-wire";
import { videoCaps, type VideoJob, type VideoMode } from "@/lib/social/studio-core";
import { clipLink } from "@/lib/social/studio-media.server";
import { createBoard, createVideoJob, deleteVideoJob, listVideoJobs, listVideoModels, readVideoJob, videoFile } from "@/lib/social/studio.server";

const MULTIPART_MAX = 12 * 1024 * 1024;
type Raw = Record<string, unknown>;
class Refusal extends Error { constructor(readonly status: number, readonly code: string, message?: string) { super(message ?? ""); } }

/** JSON, or the form with files that the OpenAI libraries send. */
async function readBody(request: Request): Promise<Raw> {
  if ((request.headers.get("content-type") ?? "").toLowerCase().startsWith("multipart/form-data")) {
    const declared = Number(request.headers.get("content-length") ?? 0);
    if (!declared || declared > MULTIPART_MAX) throw new Refusal(413, "request_too_large", "A form must state its length and fit into 12 MB. Send https links for larger pictures.");
    const form = await request.formData().catch(() => { throw new Refusal(400, "invalid_request_error", "The form is not readable."); });
    const out: Raw = {};
    for (const [key, value] of form.entries()) {
      const name = key.replace(/\[\]$/, "");
      const item = typeof value === "string" ? value : `data:${value.type || "image/png"};base64,${Buffer.from(await value.arrayBuffer()).toString("base64")}`;
      out[name] = key.endsWith("[]") ? [...(Array.isArray(out[name]) ? out[name] : []), item] : item;
    }
    return out;
  }
  const body = await readApiBody(request);
  if (!body.ok) throw new Refusal(body.status, body.code, body.message);
  return body.value && typeof body.value === "object" && !Array.isArray(body.value) ? body.value as Raw : {};
}
const show = (job: VideoJob) => videoObject(job, clipLink(job.id));

/** Only clips made through the API: a key does not open what was made in Studio. */
async function ownJob(gate: GuardOk, raw: unknown): Promise<VideoJob> {
  const id = videoId(raw), job = id ? await readVideoJob(gate.userId, id) : null;
  if (!job || job.origin !== "api") throw new Refusal(404, "video_not_found", "That video was not found.");
  return job;
}
async function capsOf(name: unknown) {
  const model = (await listVideoModels()).find((item) => item.name === name);
  if (!model) throw new Refusal(404, "model_not_found", "That video model is not available. See GET /v1/videos/models.");
  return model.caps ?? videoCaps({ name: model.name, protocol: model.protocol });
}
/** The answer waits for the end of the work for as long as it was asked, up to a minute. */
async function settle(gate: GuardOk, id: string, wait: unknown, signal: AbortSignal): Promise<VideoJob> {
  const until = Date.now() + Math.min(60, Math.max(0, Number(wait) || 0)) * 1000;
  let job = await ownJob(gate, id);
  while ((job.status === "queued" || job.status === "running") && Date.now() < until && !signal.aborted) {
    await new Promise((resolve) => setTimeout(resolve, Math.min(5_000, Math.max(200, until - Date.now()))));
    job = await ownJob(gate, id);
  }
  return job;
}

async function make(gate: GuardOk, request: Request, mode: VideoMode, from?: string) {
  const raw = await readBody(request), query = new URL(request.url).searchParams;
  const source = mode === "create" ? null : await ownJob(gate, from ?? sourceId(raw));
  const model = raw.model ?? source?.model;
  const input = apiVideoInput({ ...(source ? { aspect_ratio: source.aspect, resolution: source.resolution, ...(mode === "edit" ? { seconds: source.seconds } : {}) } : {}), ...raw, model }, await capsOf(model), mode, source?.id ?? "");
  const { id } = await createVideoJob(gate.userId, input, "api");
  return { model: input.model, body: show(await settle(gate, id, raw.wait ?? query.get("wait"), request.signal)) };
}

/** Everything under /v1/videos. [path]: what goes after it. */
export async function v1Videos(request: Request, path: string): Promise<Response> {
  const gate = await guardRequest(request, "video");
  if (!gate.ok) return gate.response;
  const method = request.method === "HEAD" ? "GET" : request.method, parts = path.split("/").filter(Boolean), query = new URL(request.url).searchParams;
  const reply = async (body: unknown, model = "") => { await gate.finish({ status: 200, model }); return apiJson(200, body, gate.requestId, gate.headers); };
  try {
    const [head = "", tail = ""] = parts;
    if (parts.length > 2) throw new Refusal(404, "invalid_request_error", "Unknown address.");
    if (method === "POST" && (!head || (head === "generations" && !tail))) { const made = await make(gate, request, "create"); return reply(made.body, made.model); }
    if (method === "POST" && !tail && (head === "edits" || head === "extensions")) { const made = await make(gate, request, head === "edits" ? "edit" : "extend"); return reply(made.body, made.model); }
    if (method === "POST" && (tail === "remix" || tail === "edits" || tail === "extensions")) { const made = await make(gate, request, tail === "extensions" ? "extend" : "edit", head); return reply(made.body, made.model); }
    if (method === "POST" && head === "storyboards" && !tail) {
      const raw = await readBody(request), scenes = Array.isArray(raw.scenes) ? raw.scenes.map((item) => (typeof item === "string" ? item : String((item as Raw | null)?.prompt ?? ""))) : [];
      const input = apiVideoInput({ ...raw, prompt: scenes[0] }, await capsOf(raw.model));
      const { board, ids } = await createBoard(gate.userId, input, scenes, raw.linked !== false, "api");
      return reply({ id: board, object: "video.storyboard", data: await Promise.all(ids.map(async (id) => show(await ownJob(gate, id)))) }, input.model);
    }
    if (method === "GET" && !head) {
      const limit = Math.min(100, Math.max(1, Number(query.get("limit")) || 20)), after = videoId(query.get("after"));
      let jobs = (await listVideoJobs(gate.userId, 400, "api"));
      if (query.get("storyboard")) jobs = jobs.filter((job) => job.board === query.get("storyboard"));
      if (query.get("order") === "asc") jobs = jobs.reverse();
      const start = after ? jobs.findIndex((job) => job.id === after) + 1 : 0, page = jobs.slice(start, start + limit).map(show);
      return reply({ object: "list", data: page, first_id: page[0]?.id ?? null, last_id: page.at(-1)?.id ?? null, has_more: jobs.length > start + limit });
    }
    if (method === "GET" && head === "models" && !tail) {
      const models = await listVideoModels();
      return reply({ object: "list", data: models.map(({ name, displayName, dailyLimit, premiumOnly, caps }) => ({
        id: name, object: "video.model", display_name: displayName, daily_limit: dailyLimit, premium: premiumOnly, seconds: caps.seconds, aspect_ratios: caps.aspects, resolutions: caps.resolutions,
        first_frame: caps.first, last_frame: caps.last, reference_images: caps.refs, edit: caps.edit, extend: caps.extend, audio: caps.audio, negative_prompt: caps.negative, seed: caps.seed, needs_image: caps.needsImage,
      })) });
    }
    if (method === "GET" && head === "presets" && !tail) {
      const { PRESETS } = await import("@/lib/social/studio-presets");
      return reply({ object: "list", data: PRESETS.map(({ id, group, name }) => ({ id, group, name })) });
    }
    if (method === "GET" && head && !tail) { const job = await settle(gate, head, query.get("wait"), request.signal); return reply(show(job), job.model); }
    if (method === "GET" && head && (tail === "content" || tail === "thumbnail")) {
      const job = await ownJob(gate, head);
      if (job.status !== "done") throw new Refusal(409, "video_not_ready", "The video is not ready yet.");
      const address = new URL(request.url); address.search = "";
      if (tail === "thumbnail" || query.get("variant") === "thumbnail") address.searchParams.set("cover", "1"); else address.searchParams.set("download", "1");
      const file = await videoFile(new Request(address, { headers: request.headers, signal: request.signal }), gate.userId, job.id);
      if (!file.ok) throw new Refusal(file.status === 404 ? 404 : 410, "video_expired", "The file is no longer available.");
      await gate.finish({ status: file.status, model: job.model });
      return withCors(file);
    }
    if (method === "DELETE" && head && !tail) { const job = await ownJob(gate, head); await deleteVideoJob(gate.userId, job.id); return reply({ id: `video_${job.id}`, object: "video.deleted", deleted: true }, job.model); }
    await gate.finish({ status: 405 });
    return methodNotAllowed("openai");
  } catch (error) {
    const said = error instanceof Error ? error.message : "";
    // The rules of Studio are written for people and in Russian, they pass as they are; anything else stays inside.
    const known = error instanceof Refusal ? error : /^[А-ЯЁ]/.test(said) && said.length < 200
      ? new Refusal(/Лимит|Слишком|Дождитесь/.test(said) ? 429 : /Premium/.test(said) ? 403 : 400, /Лимит|Слишком|Дождитесь/.test(said) ? "rate_limit_exceeded" : "invalid_request_error", said) : null;
    if (!known) console.error("[api] video", error instanceof Error ? error.name : "failed");
    await gate.finish({ status: known?.status ?? 502 });
    return apiError("openai", known?.status ?? 502, known?.code ?? "upstream_error", gate.requestId, known?.message || undefined, gate.headers);
  }
}
export function videoPreflight(): Response {
  const headers = corsHeaders();
  headers.set("access-control-allow-methods", "GET, POST, DELETE, OPTIONS");
  return new Response(null, { status: 204, headers });
}

// ---------- Speech ----------

const FORMATS: Record<string, { args: string[]; type: string }> = {
  mp3: { args: ["-c:a", "libmp3lame", "-b:a", "128k", "-f", "mp3"], type: "audio/mpeg" }, opus: { args: ["-c:a", "libopus", "-b:a", "64k", "-f", "ogg"], type: "audio/ogg" },
  aac: { args: ["-c:a", "aac", "-b:a", "128k", "-f", "adts"], type: "audio/aac" }, flac: { args: ["-c:a", "flac", "-f", "flac"], type: "audio/flac" },
  wav: { args: ["-c:a", "pcm_s16le", "-f", "wav"], type: "audio/wav" }, pcm: { args: ["-ac", "1", "-ar", "24000", "-c:a", "pcm_s16le", "-f", "s16le"], type: "audio/pcm" },
};
async function convert(bytes: Buffer, format: string): Promise<Buffer | null> {
  const { spawn } = await import("node:child_process");
  return new Promise((resolve) => {
    const child = spawn("ffmpeg", ["-hide_banner", "-loglevel", "error", "-protocol_whitelist", "pipe", "-threads", "1", "-i", "pipe:0", "-vn", ...FORMATS[format].args, "pipe:1"], { stdio: ["pipe", "pipe", "ignore"], shell: false });
    const parts: Buffer[] = [], timer = setTimeout(() => child.kill("SIGKILL"), 20_000);
    child.stdout.on("data", (part: Buffer) => parts.push(part));
    child.on("error", () => { clearTimeout(timer); resolve(null); });
    child.on("close", (code) => { clearTimeout(timer); resolve(code === 0 && parts.length ? Buffer.concat(parts) : null); });
    child.stdin.on("error", () => undefined);
    child.stdin.end(bytes);
  });
}

export async function v1Speech(request: Request): Promise<Response> {
  const gate = await guardRequest(request, "audio");
  if (!gate.ok) return gate.response;
  const fail = async (status: number, code: string, message?: string) => { await gate.finish({ status }); return apiError("openai", status, code, gate.requestId, message, gate.headers); };
  try {
    const raw = await readBody(request), wanted = typeof raw.response_format === "string" ? raw.response_format : "mp3";
    if (!FORMATS[wanted]) return await fail(400, "invalid_request_error", "response_format: mp3, opus, aac, flac, wav or pcm.");
    const [{ readyVoices }, { sayReady }] = await Promise.all([import("@/lib/voice-engines.server"), import("@/lib/voice-studio.server")]);
    const voices = await readyVoices(), name = typeof raw.voice === "string" ? raw.voice.trim() : typeof (raw.voice as Raw | null)?.id === "string" ? String((raw.voice as Raw).id) : "";
    const low = name.toLowerCase(), voice = name ? voices.find((item) => item.id === name || item.id.slice(item.id.indexOf(":") + 1) === name || item.name.toLowerCase() === low) : voices[0];
    if (!voice) return await fail(404, "voice_not_found", "That voice is not available. See GET /v1/audio/voices.");
    const speed = Number(raw.speed ?? 1), step = [0.8, 0.9, 1, 1.1, 1.2].reduce((best, item) => (Math.abs(item - speed) < Math.abs(best - speed) ? item : best), 1);
    const said = await sayReady(gate.userId, { voice: voice.id, text: raw.input ?? raw.text, speed: step }, request.signal);
    if (!said.ok) return await fail(said.status, said.status === 429 ? "rate_limit_exceeded" : said.status === 400 ? "invalid_request_error" : "upstream_error", said.status === 400 ? "input must be from 2 to 3000 characters." : undefined);
    const type = said.headers.get("content-type") ?? "", bytes = Buffer.from(await said.arrayBuffer());
    const sound = type === FORMATS[wanted].type ? bytes : await convert(bytes, wanted);
    if (!sound) return await fail(502, "upstream_error");
    await gate.finish({ status: 200, model: voice.id });
    return withCors(new Response(new Uint8Array(sound), { headers: { ...gate.headers, "content-type": FORMATS[wanted].type, "content-length": String(sound.length), "cache-control": "no-store", "x-request-id": gate.requestId } }));
  } catch (error) {
    if (error instanceof Refusal) return fail(error.status, error.code, error.message);
    console.error("[api] speech", error instanceof Error ? error.name : "failed");
    return fail(502, "upstream_error");
  }
}
export async function v1Voices(request: Request): Promise<Response> {
  const gate = await guardRequest(request, "audio");
  if (!gate.ok) return gate.response;
  const { readyVoices } = await import("@/lib/voice-engines.server");
  const voices = await readyVoices().catch(() => []);
  await gate.finish({ status: 200 });
  return apiJson(200, { object: "list", data: voices.map(({ id, name, note, preview }) => ({ id, object: "voice", name, description: note, preview_url: preview || null })) }, gate.requestId, gate.headers);
}
