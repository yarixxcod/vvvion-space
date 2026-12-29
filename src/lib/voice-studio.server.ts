import { auth } from "@/lib/auth/server";
import { assertActive } from "@/lib/social/access";
import { checkChatRate } from "@/lib/ai/chat-rate.server";
import { signedMirrorOrigin } from "@/lib/mirror-identity.server";
import { MAIN_HOST, MAIN_ORIGIN, MIRROR_HOST } from "@/lib/site-hosts";
import { readyVoices, voiceEngines } from "./voice-engines.server";
import { CLONERS, formatOf, speakInput } from "./voice-engines";
import { MAX_WIDE_BYTES } from "./voice-studio";

export function error(status: number, code: string) {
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
  invalid: "Проверьте запись, текст и разрешение", large: "Файл больше 12 МБ", reference: "Запись не подходит. Нужны от 3 секунд чистой речи без музыки", words: "Не удалось разобрать слова в образце. Напишите, что в нём сказано", full: "Можно хранить 12 голосов. Удалите ненужный", missing: "Этого голоса уже нет", busy: "Студия занята. Попробуйте чуть позже",
  limit: "Слишком часто. Подождите 10 минут", unconfigured: "Этот голос сейчас не подключён",
};

export const plain = (output: Buffer, type: string, name: string) => new Response(new Uint8Array(output), { headers: {
  "content-type": type, "content-disposition": `attachment; filename="${name}"`, "cache-control": "private, no-store", "x-content-type-options": "nosniff",
} });

/** What is connected now: engines for a voice by a sample, ready voices, other tools and the voices the person keeps. */
export async function voiceState(userId?: string) {
  const [engines, voices, samples] = await Promise.all([voiceEngines(), readyVoices(), userId ? import("./voice-library.server").then((mod) => mod.samplesOf(userId)).catch(() => []) : []]);
  return { providers: { elevenlabs: Boolean(engines.elevenlabs), fish: Boolean(engines.fish), "qwen-cloud": Boolean(engines["qwen-cloud"]), qwen: Boolean(engines.qwen) },
    // The same with the newer ones: the first shape is what older apps read.
    cloners: CLONERS.filter((id) => engines[id]), tools: engines.elevenlabs ? ["change", "sound", "clean", "design"] : [], voices, samples };
}

/** Text with a voice, within the pace one person may keep. */
export async function sayReady(userId: string, raw: unknown, aborted: AbortSignal): Promise<Response> {
  const signal = AbortSignal.any([aborted, AbortSignal.timeout(120_000)]);
  const input = speakInput(raw);
  if (!input) return error(400, "invalid");
  const own = await checkChatRate(`voice-ready:${userId}`, 15);
  if (own !== 200) return error(own, own === 429 ? "limit" : "unavailable");
  const { finished, sayWith } = await import("./voice-tools.server");
  const said = await sayWith(userId, input, signal);
  return said instanceof Response ? said : finished(said, input.format);
}

/** One request of a person who has already been let in. The site and the app both come here. */
export async function voiceMake(userId: string, body: ReadableStream<Uint8Array> | null, aborted: AbortSignal): Promise<Response> {
  let raw: unknown;
  try { raw = JSON.parse((await readLimited(body, MAX_WIDE_BYTES)).toString("utf8")); }
  catch (e) { const large = e instanceof Error && e.message === "large"; return error(large ? 413 : 400, large ? "large" : "invalid"); }
  const mode = (raw as { mode?: unknown } | null)?.mode;
  if (mode === "speak") return sayReady(userId, raw, aborted);
  const { cloneOnce, finished, voiceTool } = await import("./voice-tools.server");
  if (typeof mode === "string") return voiceTool(userId, mode, raw as Record<string, unknown>, AbortSignal.any([aborted, AbortSignal.timeout(170_000)]));
  const said = await cloneOnce(userId, raw, AbortSignal.any([aborted, AbortSignal.timeout(150_000)]));
  return said instanceof Response ? said : finished(said, formatOf((raw as { format?: unknown } | null)?.format));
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
    if (request.method === "GET") return Response.json(await voiceState(user.id), { headers: { "cache-control": "private, no-store" } });
    if (!request.headers.get("content-type")?.startsWith("application/json")) return error(415, "invalid");
    if (Number(request.headers.get("content-length")) > MAX_WIDE_BYTES) return error(413, "large");
    return await voiceMake(user.id, request.body, request.signal);
  } catch {
    return error(503, "unavailable");
  }
}
