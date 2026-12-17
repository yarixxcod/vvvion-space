import { auth } from "@/lib/auth/server";
import { assertActive } from "@/lib/social/access";
import { qwenCloudConfig, qwenCloudAudio } from "./voice-qwen-cloud.server";
import { encode } from "@msgpack/msgpack";
import { checkChatRate } from "@/lib/ai/chat-rate.server";
import { signedMirrorOrigin } from "@/lib/mirror-identity.server";
import { MAIN_HOST, MAIN_ORIGIN, MIRROR_HOST } from "@/lib/site-hosts";
import { audioKind, MAX_BODY_BYTES, MAX_RESULT_BYTES, validateVoiceInput } from "./voice-studio";

function error(status: number, code: string) {
  return Response.json({ code }, { status, headers: { "cache-control": "private, no-store" } });
}
function qwenConfig() {
  const raw = process.env.VVVION_VOICE_WORKER_URL?.trim();
  const token = process.env.VVVION_VOICE_WORKER_TOKEN?.trim();
  if (!raw || !token || token.length < 32) return null;
  try {
    const url = new URL(raw);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.pathname !== "/"
    )
      return null;
    return { url: new URL("/synthesize", url).href, token };
  } catch {
    return null;
  }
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
    const worker = qwenConfig(),
      cloud = qwenCloudConfig();
    const fishKey =
      process.env.VVVION_FISH_HOSTED_APPROVED === "1"
        ? process.env.VVVION_FISH_API_KEY?.trim()
        : undefined;
    if (request.method === "GET")
      return Response.json(
        {
          providers: {
            qwen: Boolean(worker),
            fish: Boolean(fishKey),
            "qwen-cloud": Boolean(cloud),
          },
        },
        { headers: { "cache-control": "private, no-store" } },
      );
    if (!worker && !fishKey && !cloud) return error(503, "unconfigured");
    if (!request.headers.get("content-type")?.startsWith("application/json"))
      return error(415, "invalid");
    const limit = Number(request.headers.get("content-length"));
    if (limit > MAX_BODY_BYTES) return error(413, "large");
    let payload;
    try {
      payload = validateVoiceInput(
        JSON.parse((await readLimited(request.body, MAX_BODY_BYTES)).toString("utf8")),
      );
    } catch (e) {
      return error(
        e instanceof Error && e.message === "large" ? 413 : 400,
        e instanceof Error && e.message === "large" ? "large" : "invalid",
      );
    }
    if (!payload) return error(400, "invalid");
    if (
      payload.provider === "fish" ? !fishKey : payload.provider === "qwen-cloud" ? !cloud : !worker
    )
      return error(503, "unconfigured");
    const personal = await checkChatRate(`voice:${user.id}`, 3);
    if (personal !== 200) return error(personal, personal === 429 ? "limit" : "unavailable");
    const shared = await checkChatRate("voice:global", 12);
    if (shared !== 200) return error(shared, shared === 429 ? "busy" : "unavailable");
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(120_000)]);
    // Fish's supported instant clone transport is MessagePack with binary audio; never create a persistent voice.
    const upstream =
      payload.provider === "fish"
        ? await fetch("https://api.fish.audio/v1/tts", {
            method: "POST",
            redirect: "error",
            headers: {
              authorization: `Bearer ${fishKey}`,
              "content-type": "application/msgpack",
              model: "s3-pro-free",
            },
            body: new Uint8Array(
              encode({
                text: payload.text,
                references: [
                  { audio: Buffer.from(payload.reference, "base64"), text: payload.transcript },
                ],
                format: "opus",
                opus_bitrate: 64000,
                latency: "balanced",
              }),
            ),
            signal,
          })
        : payload.provider === "qwen-cloud"
          ? await qwenCloudAudio(cloud!, payload, signal)
          : await fetch(worker!.url, {
              method: "POST",
              redirect: "error",
              headers: {
                authorization: `Bearer ${worker!.token}`,
                "content-type": "application/json",
              },
              body: JSON.stringify(payload),
              signal,
            });
    if (!upstream.ok) {
      await upstream.body?.cancel();
      return upstream.status === 400
        ? error(400, "reference")
        : upstream.status === 429
          ? error(429, "busy")
          : error(503, "unavailable");
    }
    if (
      !/^(audio\/(ogg|opus|x-ogg)|application\/(ogg|octet-stream))(?:;|$)/i.test(
        upstream.headers.get("content-type") || "",
      )
    ) {
      await upstream.body?.cancel();
      return error(502, "unavailable");
    }
    const output = await readLimited(upstream.body, MAX_RESULT_BYTES);
    if (audioKind(output) !== "ogg" || !output.includes(Buffer.from("OpusHead")))
      return error(502, "unavailable");
    return new Response(new Uint8Array(output), {
      headers: {
        "content-type": "audio/ogg",
        "content-disposition": 'attachment; filename="vvvion-voice.ogg"',
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
      },
    });
  } catch {
    return error(503, "unavailable");
  }
}
