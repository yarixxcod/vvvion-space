import { randomBytes } from "node:crypto";
import { MAX_RESULT_BYTES } from "./voice-studio";
const MODEL = "qwen-audio-3.1-tts-flash";
export function qwenCloudConfig() {
  const key = process.env.VVVION_QWEN_API_KEY?.trim(),
    workspace = process.env.VVVION_QWEN_WORKSPACE?.trim();
  if (
    process.env.VVVION_QWEN_CLOUD_ENABLED !== "1" ||
    !key ||
    !workspace ||
    !/^[a-z0-9-]{8,80}$/i.test(workspace)
  )
    return null;
  return {
    key,
    base: `https://${workspace}.ap-southeast-1.maas.aliyuncs.com/api/v1/services/audio/tts`,
  };
}
type Config = NonNullable<ReturnType<typeof qwenCloudConfig>>;
export async function qwenCloudAudio(
  config: Config,
  payload: { text: string; reference: string },
  signal: AbortSignal,
) {
  const prefix = "vv" + randomBytes(4).toString("hex");
  let voice: string | undefined;
  async function enrollment(input: Record<string, unknown>, requestSignal: AbortSignal) {
    const r = await fetch(config.base + "/customization", {
      method: "POST",
      redirect: "error",
      headers: { authorization: `Bearer ${config.key}`, "content-type": "application/json" },
      body: JSON.stringify({ model: "voice-enrollment", input }),
      signal: requestSignal,
    });
    if (!r.ok) {
      await r.body?.cancel();
      throw new Error("enrollment failed");
    }
    const data = await r.json();
    if (data.code) throw new Error("enrollment failed");
    return data.output;
  }
  const matches = (v: unknown): v is string =>
    typeof v === "string" &&
    v.startsWith(`${MODEL}-${prefix}-`) &&
    /^[a-zA-Z0-9_.-]{12,200}$/.test(v);
  try {
    const created = await enrollment(
      {
        action: "create_voice",
        target_model: MODEL,
        prefix,
        audio: `data:audio/wav;base64,${payload.reference}`,
        max_prompt_audio_length: 30,
      },
      signal,
    );
    if (!matches(created?.voice_id)) throw new Error("invalid voice");
    voice = created.voice_id;
    const r = await fetch(config.base + "/SpeechSynthesizer", {
      method: "POST",
      redirect: "error",
      headers: {
        authorization: `Bearer ${config.key}`,
        "content-type": "application/json",
        "X-DashScope-SSE": "enable",
      },
      body: JSON.stringify({
        model: MODEL,
        input: { text: payload.text, voice, format: "opus", sample_rate: 48000, bit_rate: 64 },
      }),
      signal,
    });
    if (!r.ok || !r.body) {
      await r.body?.cancel();
      throw new Error("synthesis failed");
    }
    const reader = r.body.getReader();
    const decoder = new TextDecoder();
    let pending = "",
      finished = false,
      total = 0;
    const chunks: Buffer[] = [];
    function line(raw: string) {
      if (!raw.startsWith("data:")) return;
      const row = JSON.parse(raw.slice(5));
      if (row.code) throw Error("synthesis failed");
      const d = row.output?.audio?.data;
      if (typeof d === "string" && d) {
        const b = Buffer.from(d, "base64");
        total += b.length;
        if (total > MAX_RESULT_BYTES) throw Error("large");
        chunks.push(b);
      }
      if (row.output?.finish_reason === "stop") finished = true;
    }
    try {
      while (!finished) {
        const { done, value } = await reader.read();
        if (done) {
          pending += decoder.decode();
          if (pending) line(pending);
          break;
        }
        pending += decoder.decode(value, { stream: true });
        if (pending.length > MAX_RESULT_BYTES * 2) throw Error("large");
        const lines = pending.split(/\r?\n/);
        pending = lines.pop() || "";
        for (const l of lines) {
          line(l);
          if (finished) break;
        }
      }
    } finally {
      await reader.cancel().catch(() => {});
      reader.releaseLock();
    }
    if (!finished || !total) throw Error("incomplete audio");
    return new Response(new Uint8Array(Buffer.concat(chunks)), {
      headers: { "content-type": "audio/ogg" },
    });
  } finally {
    // Independent cleanup even if the client cancelled. Only delete voices issued for this request.
    // If enrollment timed out after creating a voice, look up this unique prefix, never other voices.
    try {
      if (!voice) {
        const found = await enrollment(
          { action: "list_voice", prefix, page_size: 10, page_index: 0 },
          AbortSignal.timeout(8000),
        );
        const ids = Array.isArray(found?.voice_list)
          ? found.voice_list.map((x: { voice_id?: unknown }) => x.voice_id).filter(matches)
          : [];
        for (const id of ids)
          await enrollment({ action: "delete_voice", voice_id: id }, AbortSignal.timeout(8000));
      } else
        await enrollment({ action: "delete_voice", voice_id: voice }, AbortSignal.timeout(8000));
    } catch {
      console.warn("[voice-studio] Qwen temporary voice cleanup requires review");
    }
  }
}
