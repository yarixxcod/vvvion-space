import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { auth } from "@/lib/auth/server";
import { assertActive } from "@/lib/social/access";
import { qwenCloudConfig, qwenCloudAudio } from "./voice-qwen-cloud.server";
import { encode } from "@msgpack/msgpack";
import { checkChatRate } from "@/lib/ai/chat-rate.server";
import { signedMirrorOrigin } from "@/lib/mirror-identity.server";
import { MAIN_HOST, MAIN_ORIGIN, MIRROR_HOST } from "@/lib/site-hosts";
import { elevenClone, readyVoices, speakReady, voiceEngines, workerAddress } from "./voice-engines.server";
import { speakInput } from "./voice-engines";
import { audioKind, MAX_BODY_BYTES, MAX_RESULT_BYTES, validateVoiceInput } from "./voice-studio";

function error(status: number, code: string) {
  return Response.json({ code }, { status, headers: { "cache-control": "private, no-store" } });
}
export function voiceOriginOk(request: Request, mirror?: string) {
  const url = new URL(request.url);
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return false;
  if (
    !mirror &&
    (url.hostname === MIRROR_HOST ||
      (request.headers.get("host") && request.headers.get("host") !== url.host))
  )
    return false;
  const expected = mirror ?? (url.hostname === MAIN_HOST ? MAIN_ORIGIN : url.origin);
  const origin = request.headers.get("origin");
  return request.method === "GET" ? !origin || origin === expected : origin === expected;
}
export async function readLimited(body: ReadableStream<Uint8Array> | null, max: number) {
  if (!body) throw new Error("empty");
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) {
        await reader.cancel();
        throw new Error("large");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, size);
}
/** The same refusals in words, for the app. */
export const VOICE_SAID: Record<string, string> = {
  invalid: "Проверьте запись, текст и разрешение", large: "Запись больше 4 МБ", reference: "Запись не подходит. Нужны от 3 до 30 секунд чистой речи", busy: "Студия занята. Попробуйте чуть позже",
  limit: "Слишком часто. Подождите 10 минут", unconfigured: "Этот голос сейчас не подключён",
};

/** A sample in any format becomes the plain sound the engines understand: one channel, 24 kHz, from 3 to 30 seconds. */
async function plainSample(reference: unknown): Promise<string | null> {
  if (typeof reference !== "string" || reference.length > MAX_BODY_BYTES || !/^[A-Za-z0-9+/]+={0,2}$/.test(reference)) return null;
  const folder = await mkdtemp(join(tmpdir(), "vvvion-voice-"));
  try {
    const from = join(folder, "sample"), to = join(folder, "sample.raw");
    await writeFile(from, Buffer.from(reference, "base64"), { mode: 0o600 });
    const done = await new Promise<boolean>((resolve) => {
      const child = spawn("ffmpeg", ["-hide_banner", "-loglevel", "error", "-nostdin", "-y", "-protocol_whitelist", "file", "-threads", "1", "-i", from, "-map", "0:a:0", "-vn", "-t", "30", "-ac", "1", "-ar", "24000", "-f", "s16le", to], { stdio: "ignore", shell: false });
      const timer = setTimeout(() => child.kill("SIGKILL"), 15_000);
      child.on("error", () => { clearTimeout(timer); resolve(false); });
      child.on("close", (code) => { clearTimeout(timer); resolve(code === 0); });
    });
    const sound = done ? await readFile(to).catch(() => null) : null;
    if (!sound || sound.length < 3 * 48_000) return null;
    const head = Buffer.alloc(44);
    head.write("RIFF", 0); head.writeUInt32LE(sound.length + 36, 4); head.write("WAVEfmt ", 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
    head.writeUInt32LE(24_000, 24); head.writeUInt32LE(48_000, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write("data", 36); head.writeUInt32LE(sound.length, 40);
    return Buffer.concat([head, sound]).toString("base64");
  } finally { await rm(folder, { recursive: true, force: true }); }
}

const plain = (output: Buffer, type: string, name: string) => new Response(new Uint8Array(output), { headers: {
  "content-type": type, "content-disposition": `attachment; filename="${name}"`, "cache-control": "private, no-store", "x-content-type-options": "nosniff",
} });

/** What is connected now: engines for a voice by a sample, and ready voices. */
export async function voiceState() {
  const [engines, voices] = await Promise.all([voiceEngines(), readyVoices()]);
  return { providers: { elevenlabs: Boolean(engines.elevenlabs), fish: Boolean(engines.fish), "qwen-cloud": Boolean(engines["qwen-cloud"]), qwen: Boolean(engines.qwen) }, voices };
}

/** Text with a ready voice, within the pace one person may keep. */
export async function sayReady(userId: string, raw: unknown, aborted: AbortSignal): Promise<Response> {
  const signal = AbortSignal.any([aborted, AbortSignal.timeout(120_000)]);
  const input = speakInput(raw);
  if (!input) return error(400, "invalid");
  const own = await checkChatRate(`voice-ready:${userId}`, 15);
  if (own !== 200) return error(own, own === 429 ? "limit" : "unavailable");
  const upstream = await speakReady(input, signal);
  if (!upstream.ok) { await upstream.body?.cancel(); return upstream.status === 429 ? error(429, "busy") : error(503, upstream.status === 503 ? "unconfigured" : "unavailable"); }
  const output = await readLimited(upstream.body, MAX_RESULT_BYTES), kind = audioKind(output);
  return kind ? plain(output, kind === "mp3" ? "audio/mpeg" : kind === "ogg" ? "audio/ogg" : "audio/wav", `vvvion-voice.${kind}`) : error(502, "unavailable");
}

/** One request of a person who has already been let in. The site and the app both come here. */
export async function voiceMake(userId: string, body: ReadableStream<Uint8Array> | null, aborted: AbortSignal): Promise<Response> {
  let raw: unknown;
  try { raw = JSON.parse((await readLimited(body, MAX_BODY_BYTES)).toString("utf8")); }
  catch (e) { const large = e instanceof Error && e.message === "large"; return error(large ? 413 : 400, large ? "large" : "invalid"); }
  const signal = AbortSignal.any([aborted, AbortSignal.timeout(120_000)]);
  if ((raw as { mode?: unknown } | null)?.mode === "speak") {
    return sayReady(userId, raw, signal);
  }
  if ((raw as { convert?: unknown } | null)?.convert === true) {
    const reference = await plainSample((raw as { reference?: unknown }).reference);
    if (!reference) return error(400, "reference");
    raw = { ...(raw as object), reference };
  }
  const payload = validateVoiceInput(raw);
  if (!payload) return error(400, "invalid");
  const engine = (await voiceEngines())[payload.provider];
  if (!engine) return error(503, "unconfigured");
  const personal = await checkChatRate(`voice:${userId}`, 3);
  if (personal !== 200) return error(personal, personal === 429 ? "limit" : "unavailable");
  const shared = await checkChatRate("voice:global", 12);
  if (shared !== 200) return error(shared, shared === 429 ? "busy" : "unavailable");
  // Fish's supported instant clone transport is MessagePack with binary audio; never create a persistent voice.
  const upstream =
    payload.provider === "elevenlabs"
      ? await elevenClone(engine, payload, signal)
      : payload.provider === "fish"
        ? await fetch("https://api.fish.audio/v1/tts", {
            method: "POST",
            redirect: "error",
            headers: { authorization: `Bearer ${engine.key}`, "content-type": "application/msgpack", model: "s3-pro-free" },
            body: new Uint8Array(encode({
              text: payload.text, references: [{ audio: Buffer.from(payload.reference, "base64"), text: payload.transcript }],
              format: "opus", opus_bitrate: 64000, latency: "balanced",
            })),
            signal,
          })
        : payload.provider === "qwen-cloud"
          ? await qwenCloudAudio(qwenCloudConfig(engine.key, engine.workspace), payload, signal)
          : await fetch(workerAddress(engine)!, {
              method: "POST",
              redirect: "error",
              headers: { authorization: `Bearer ${engine.key}`, "content-type": "application/json" },
              body: JSON.stringify(payload),
              signal,
            });
  if (!upstream.ok) {
    await upstream.body?.cancel();
    return upstream.status === 400 ? error(400, "reference") : upstream.status === 429 ? error(429, "busy") : error(503, "unavailable");
  }
  const type = upstream.headers.get("content-type") || "";
  if (payload.provider === "elevenlabs") {
    const output = await readLimited(upstream.body, MAX_RESULT_BYTES);
    return audioKind(output) === "mp3" ? plain(output, "audio/mpeg", "vvvion-voice.mp3") : error(502, "unavailable");
  }
  if (!/^(audio\/(ogg|opus|x-ogg)|application\/(ogg|octet-stream))(?:;|$)/i.test(type)) {
    await upstream.body?.cancel();
    return error(502, "unavailable");
  }
  const output = await readLimited(upstream.body, MAX_RESULT_BYTES);
  if (audioKind(output) !== "ogg" || !output.includes(Buffer.from("OpusHead"))) return error(502, "unavailable");
  return plain(output, "audio/ogg", "vvvion-voice.ogg");
}

export async function voiceStudio(request: Request): Promise<Response> {
  if (!voiceOriginOk(request, signedMirrorOrigin())) return error(403, "origin");
  try {
    const user = (await auth.api.getSession({ headers: request.headers }))?.user;
    if (!user) return error(401, "guest");
    try {
      await assertActive(user.id);
    } catch {
      return error(403, "blocked");
    }
    if (request.method === "GET") return Response.json(await voiceState(), { headers: { "cache-control": "private, no-store" } });
    if (!request.headers.get("content-type")?.startsWith("application/json")) return error(415, "invalid");
    if (Number(request.headers.get("content-length")) > MAX_BODY_BYTES) return error(413, "large");
    return await voiceMake(user.id, request.body, request.signal);
  } catch {
    return error(503, "unavailable");
  }
}
