import { spawn } from "node:child_process";
import { getSql } from "@/lib/db";
import { checkChatRate } from "@/lib/ai/chat-rate.server";
import { assertDiskRoom, storeDiskVoice } from "@/lib/social/disk";
import { isDiskPath } from "@/lib/social/disk-path";
import { audioBase64, speechEndpoint } from "./tts.server";
import { audioKind } from "@/lib/voice-studio";
import { readLimited } from "@/lib/voice-studio.server";
import { isOggOpus, voiceReplyInput, type VoiceTone } from "./voice-reply";
import type { ChatFile } from "./types";

const MAX_AUDIO_BYTES = 4 * 1024 * 1024;
const MAX_OGG_BYTES = 2 * 1024 * 1024;
const toneInstruction: Record<VoiceTone, string> = {
  warm: "Warm, sincere and natural conversational delivery.",
  cheerful: "Bright, quietly amused, natural conversational delivery.",
  calm: "Calm, reassuring, gentle and conversational.",
  thoughtful: "Thoughtful, reflective, natural conversational delivery.",
};
let converting = false;

/** Fixed decoder/encoder, no shell or filesystem input, hard size/time caps.
 * Keep only one conversion in flight on a small Oracle instance. */
export async function normalizeVoiceOgg(input: Buffer, signal: AbortSignal): Promise<Buffer | undefined> {
  if (signal.aborted || input.length > MAX_AUDIO_BYTES) return;
  if (isOggOpus(input) && input.length <= MAX_OGG_BYTES) return input;
  const format = audioKind(input);
  if (!format || converting) return;
  converting = true;
  try {
    return await new Promise<Buffer | undefined>((resolve) => {
      let child: ReturnType<typeof spawn>;
      try {
        child = spawn("ffmpeg", [
          "-hide_banner", "-loglevel", "error", "-nostdin", "-protocol_whitelist", "pipe",
          "-threads", "1", "-f", format, "-i", "pipe:0", "-map", "0:a:0",
          "-vn", "-sn", "-dn", "-map_metadata", "-1", "-t", "120",
          "-ac", "1", "-ar", "24000", "-c:a", "libopus", "-b:a", "32k",
          "-threads", "1", "-f", "ogg", "pipe:1",
        ], { stdio: ["pipe", "pipe", "ignore"], shell: false });
      } catch { resolve(undefined); return; }
      const chunks: Buffer[] = [];
      let size = 0;
      let failed = false;
      const kill = () => { failed = true; child.kill("SIGKILL"); };
      const timeout = setTimeout(kill, 8_000);
      signal.addEventListener("abort", kill, { once: true });
      if (signal.aborted) kill();
      child.stdout?.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_OGG_BYTES) { kill(); return; }
        chunks.push(chunk);
      });
      child.on("error", () => { failed = true; });
      child.stdin?.on("error", kill);
      child.on("close", (code) => {
        clearTimeout(timeout);
        signal.removeEventListener("abort", kill);
        const result = code === 0 && !failed ? Buffer.concat(chunks) : undefined;
        resolve(result && isOggOpus(result) ? result : undefined);
      });
      child.stdin?.end(input);
    });
  } finally { converting = false; }
}

export async function voiceReplyReady(): Promise<boolean> {
  try {
    const sql = await getSql();
    const [row] = await sql<{ name: string }>`select name from tts_models where api_key <> '' order by created_at asc limit 1`;
    return Boolean(row);
  } catch { return false; }
}

/** Called only by the authenticated, tracked builtin chat path after a complete
 * reply. It never transmits prompts, hidden reasoning, private history or files. */
export async function makeVoiceReply(userId: string, text: string, tone: VoiceTone, parent: AbortSignal): Promise<ChatFile | undefined> {
  const input = voiceReplyInput(text);
  if (!userId || !input || parent.aborted) return;
  try {
    if (await assertDiskRoom(userId)) return;
    if (await checkChatRate(`voice-reply:${userId}`, 3) !== 200 || await checkChatRate("voice-reply:global", 20) !== 200) return;
    const sql = await getSql();
    const [model] = await sql<{ name: string; base_url: string; api_key: string; voice: string }>`
      select name, base_url, api_key, voice from tts_models where api_key <> ''
      order by created_at asc limit 1
    `;
    if (!model?.api_key) return;
    const endpoint = speechEndpoint(model.base_url || "");
    if (!endpoint) return;
    const signal = AbortSignal.any([parent, AbortSignal.timeout(24_000)]);
    const base = { model: model.name, input, voice: model.voice?.trim() || "alloy",
      ...(model.name.startsWith("gpt-4o-mini-tts") ? { instructions: toneInstruction[tone] } : {}) };
    // MP3 is known to work with the configured TTS API. Convert once instead of
    // paying for two speech generations just to negotiate a container format.
    const invoke = (body: Record<string, unknown>) => fetch(endpoint, {
      method: "POST", redirect: "error", signal,
      headers: { authorization: `Bearer ${model.api_key}`, "content-type": "application/json", accept: "audio/*, application/json" },
      body: JSON.stringify(body),
    });
    let upstream = await invoke({ ...base, response_format: "mp3" });
    if (!upstream.ok) {
      const error = await readLimited(upstream.body, 16_384).catch(() => Buffer.alloc(0));
      // A rejected format is not synthesized audio. Retry once only for an
      // explicit 400/422 schema complaint; never retry on timeout or 429.
      if (![400, 422].includes(upstream.status) || !/(?:response_format|unknown parameter|unsupported format)/i.test(error.toString("utf8"))) return;
      upstream = await invoke(base);
      if (!upstream.ok) { await upstream.body?.cancel().catch(() => undefined); return; }
    }
    const type = (upstream.headers.get("content-type") || "").toLowerCase();
    let bytes: Buffer;
    if (type.includes("json") || type.startsWith("text/")) {
      const raw = await readLimited(upstream.body, Math.ceil(MAX_AUDIO_BYTES / 3) * 4 + 16_384);
      const b64 = audioBase64(JSON.parse(raw.toString("utf8")));
      if (!b64 || !/^[a-z0-9+/]+={0,2}$/i.test(b64)) return;
      bytes = Buffer.from(b64, "base64");
    } else {
      bytes = await readLimited(upstream.body, MAX_AUDIO_BYTES);
    }
    const ogg = await normalizeVoiceOgg(bytes, signal);
    if (!ogg || signal.aborted) return;
    const url = await storeDiskVoice(userId, ogg);
    if (!url || !isDiskPath(url)) return;
    return { id: crypto.randomUUID(), name: "voice.ogg", mime: "audio/ogg", kind: "audio", size: ogg.length, url };
  } catch { return; }
}
