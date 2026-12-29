import { getSql } from "@/lib/db";
import { OPENAI_VOICES, type ReadyVoice, type SpeakInput, type VoiceEngine, type VoiceTone } from "./voice-engines";
import { MAX_RESULT_BYTES } from "./voice-studio";

type Row = { id: VoiceEngine; enabled: boolean; api_key: string; base_url: string; workspace: string; model: string; voices: string };
export type EngineConfig = { key: string; base: string; workspace: string; model: string; voices: string[] };
const ELEVEN = "https://api.elevenlabs.io/v1";

/** What an administrator entered; for the engines of old, the variables of the server while the panel has nothing about them. */
export async function voiceEngines(): Promise<Partial<Record<VoiceEngine, EngineConfig>>> {
  const sql = await getSql();
  const rows = await sql<Row>`select id, enabled, api_key, base_url, workspace, model, voices from voice_engines`.catch(() => [] as Row[]);
  const out: Partial<Record<VoiceEngine, EngineConfig>> = {}, seen = new Set(rows.map((row) => row.id));
  for (const row of rows) if (row.enabled && row.api_key.trim()) {
    out[row.id] = { key: row.api_key.trim(), base: row.base_url.trim().replace(/\/+$/, ""), workspace: row.workspace.trim(), model: row.model.trim(), voices: row.voices.split(/[\n,]/).map((item) => item.trim()).filter((item) => /^[\w .-]{1,80}$/.test(item)).slice(0, 60) };
  }
  const env = (name: string) => process.env[name]?.trim() ?? "";
  const plain = { base: "", workspace: "", model: "", voices: [] as string[] };
  if (!seen.has("fish") && env("VVVION_FISH_HOSTED_APPROVED") === "1" && env("VVVION_FISH_API_KEY")) out.fish = { ...plain, key: env("VVVION_FISH_API_KEY") };
  if (!seen.has("qwen-cloud") && env("VVVION_QWEN_CLOUD_ENABLED") === "1" && env("VVVION_QWEN_API_KEY")) out["qwen-cloud"] = { ...plain, key: env("VVVION_QWEN_API_KEY"), workspace: env("VVVION_QWEN_WORKSPACE") };
  if (!seen.has("qwen") && env("VVVION_VOICE_WORKER_TOKEN")) out.qwen = { ...plain, key: env("VVVION_VOICE_WORKER_TOKEN"), base: env("VVVION_VOICE_WORKER_URL") };
  if (out["qwen-cloud"] && !/^[a-z0-9-]{8,80}$/i.test(out["qwen-cloud"].workspace)) delete out["qwen-cloud"];
  if (out.qwen && !workerAddress(out.qwen)) delete out.qwen;
  return out;
}
/** The address of the own server: https, no account inside it and no path. */
export function workerAddress(config: EngineConfig): string | null {
  if (config.key.length < 32) return null;
  try {
    const url = new URL(config.base);
    return url.protocol !== "https:" || url.username || url.password || url.search || url.hash || url.pathname !== "/" ? null : new URL("/synthesize", url).href;
  } catch { return null; }
}

let listed: { key: string; at: number; voices: ReadyVoice[] } | null = null;
async function elevenVoices(config: EngineConfig): Promise<ReadyVoice[]> {
  if (listed && listed.key === config.key && Date.now() - listed.at < 10 * 60_000) return listed.voices;
  try {
    const res = await fetch(`${ELEVEN}/voices`, { headers: { "xi-api-key": config.key }, redirect: "error", signal: AbortSignal.timeout(6_000) });
    if (!res.ok) { await res.body?.cancel(); return listed?.voices ?? []; }
    const data = await res.json() as { voices?: { voice_id?: unknown; name?: unknown; labels?: Record<string, unknown> | null; preview_url?: unknown; description?: unknown }[] };
    const voices = (data.voices ?? []).flatMap((item): ReadyVoice[] => typeof item.voice_id === "string" && /^\w{8,60}$/.test(item.voice_id) && typeof item.name === "string" && !item.name.startsWith("vvvion-") ? [{
      id: `elevenlabs:${item.voice_id}`, engine: "elevenlabs", name: item.name.slice(0, 60),
      note: ["gender", "age", "accent", "use_case"].map((key) => item.labels?.[key]).filter((word): word is string => typeof word === "string").join(", ").slice(0, 80),
      preview: typeof item.preview_url === "string" && item.preview_url.startsWith("https://") ? item.preview_url : "",
    }] : []).slice(0, 80);
    listed = { key: config.key, at: Date.now(), voices };
    return voices;
  } catch { return listed?.voices ?? []; }
}

export async function readyVoices(): Promise<ReadyVoice[]> {
  const sql = await getSql();
  const [engines, own] = await Promise.all([voiceEngines(), sql<{ voice: string }>`select voice from tts_models where api_key <> '' order by created_at asc limit 1`.catch(() => [] as { voice: string }[])]);
  return [
    ...(own[0] ? [{ id: "site:default", engine: "site" as const, name: "VVVion", note: own[0].voice, preview: "" }] : []),
    ...(engines.elevenlabs ? await elevenVoices(engines.elevenlabs) : []),
    ...(engines.openai ? (engines.openai.voices.length ? engines.openai.voices : OPENAI_VOICES).map((name) => ({ id: `openai:${name}`, engine: "openai" as const, name, note: engines.openai?.model || "gpt-4o-mini-tts", preview: "" })) : []),
  ];
}

export const eleven = (config: EngineConfig, path: string, init: RequestInit) => fetch(ELEVEN + path, { ...init, redirect: "error", headers: { ...(init.headers as Record<string, string> | undefined), "xi-api-key": config.key } });
type Manner = { speed: number; tone?: VoiceTone; lang?: string };
export const elevenSay = (config: EngineConfig, voice: string, text: string, how: Manner, signal: AbortSignal) => eleven(config, `/text-to-speech/${encodeURIComponent(voice)}?output_format=mp3_44100_128`, {
  method: "POST", headers: { "content-type": "application/json" }, signal,
  body: JSON.stringify({ text, model_id: config.model || "eleven_multilingual_v2", ...(how.lang && !/multilingual_v2/.test(config.model || "eleven_multilingual_v2") ? { language_code: how.lang } : {}),
    ...(how.speed === 1 && !how.tone ? {} : { voice_settings: { ...(how.speed === 1 ? {} : { speed: how.speed }), ...(how.tone ? { stability: how.tone.stability, similarity_boost: how.tone.similarity, style: how.tone.style } : {}) } }) }),
});

/** Text with a ready voice. */
export async function speakReady(input: SpeakInput, signal: AbortSignal): Promise<Response> {
  const engine = input.voice.slice(0, input.voice.indexOf(":")), voice = input.voice.slice(engine.length + 1);
  if (engine === "site") { const { speakText } = await import("@/lib/ai/tts.server"); return speakText(input.text, signal); }
  const engines = await voiceEngines();
  if (engine === "elevenlabs" && engines.elevenlabs) return elevenSay(engines.elevenlabs, voice, input.text, input, signal);
  if (engine === "openai" && engines.openai) {
    const { speechEndpoint } = await import("@/lib/ai/tts.server");
    const url = speechEndpoint(engines.openai.base);
    if (!url?.startsWith("https://")) return new Response(null, { status: 503 });
    return fetch(url, { method: "POST", redirect: "error", signal, headers: { authorization: `Bearer ${engines.openai.key}`, "content-type": "application/json" },
      body: JSON.stringify({ model: engines.openai.model || "gpt-4o-mini-tts", input: input.text, voice, response_format: "mp3", ...(input.speed === 1 ? {} : { speed: input.speed }) }) });
  }
  return new Response(null, { status: 503 });
}

/** SiliconFlow takes the sample inside the request itself and keeps no voice. */
export const siliconClone = (config: EngineConfig, payload: { text: string; reference: string; transcript: string; speed?: number }, signal: AbortSignal) => fetch(`${config.base || "https://api.siliconflow.com/v1"}/audio/speech`, {
  method: "POST", redirect: "error", signal, headers: { authorization: `Bearer ${config.key}`, "content-type": "application/json" },
  body: JSON.stringify({ model: config.model || "FunAudioLLM/CosyVoice2-0.5B", input: payload.text, references: [{ audio: `data:audio/wav;base64,${payload.reference}`, text: payload.transcript }], response_format: "mp3", stream: false, ...(payload.speed && payload.speed !== 1 ? { speed: payload.speed } : {}) }),
});

/** A voice by a sample: made for this request and deleted right after it, whatever the outcome. */
export async function withElevenVoice(config: EngineConfig, reference: string, signal: AbortSignal, work: (voice: string) => Promise<Response>): Promise<Response> {
  const form = new FormData();
  form.set("name", `vvvion-${crypto.randomUUID().slice(0, 12)}`);
  form.append("files", new File([Buffer.from(reference, "base64")], "sample.wav", { type: "audio/wav" }));
  const made = await eleven(config, "/voices/add", { method: "POST", body: form, signal });
  const data = await made.json().catch(() => null) as { voice_id?: unknown; requires_verification?: unknown } | null;
  const id = typeof data?.voice_id === "string" && /^\w{8,60}$/.test(data.voice_id) ? data.voice_id : "";
  if (!made.ok || !id) return new Response(null, { status: made.status === 422 || made.status === 400 ? 400 : made.status === 429 ? 429 : 503 });
  try {
    // A voice that must be verified by its owner is not used.
    if (data?.requires_verification === true) return new Response(null, { status: 400 });
    const said = await work(id);
    if (!said.ok) { await said.body?.cancel(); return new Response(null, { status: said.status }); }
    const bytes = await said.arrayBuffer();
    if (bytes.byteLength > MAX_RESULT_BYTES) return new Response(null, { status: 502 });
    return new Response(bytes, { headers: { "content-type": "audio/mpeg" } });
  } finally {
    await eleven(config, `/voices/${id}`, { method: "DELETE", signal: AbortSignal.timeout(8_000) }).then((res) => { if (!res.ok) console.warn("[voice-studio] a temporary ElevenLabs voice was not deleted"); }, () => console.warn("[voice-studio] a temporary ElevenLabs voice was not deleted"));
  }
}
export const elevenClone = (config: EngineConfig, payload: { text: string; reference: string } & Partial<Manner>, signal: AbortSignal) =>
  withElevenVoice(config, payload.reference, signal, (voice) => elevenSay(config, voice, payload.text, { speed: payload.speed ?? 1, tone: payload.tone, lang: payload.lang }, signal));
