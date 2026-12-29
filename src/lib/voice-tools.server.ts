import { encode } from "@msgpack/msgpack";
import { checkChatRate } from "@/lib/ai/chat-rate.server";
import { eleven, elevenClone, siliconClone, speakReady, voiceEngines, withElevenVoice, workerAddress, type EngineConfig } from "./voice-engines.server";
import { CLONERS, formatOf, isCloner, langOf, NEEDS_WORDS, ownVoice, speakInput, toneOf, type Cloner, type SpeakInput, type VoiceFormat, type VoiceTone } from "./voice-engines";
import { dropSample, keepSample, readSample, renameSample, samplesOf } from "./voice-library.server";
import { qwenCloudAudio, qwenCloudConfig } from "./voice-qwen-cloud.server";
import { joined, plainSample, speechFile, turned } from "./voice-sound.server";
import { audioKind, MAX_CLONE_TEXT, MAX_RESULT_BYTES } from "./voice-studio";
import { error, plain, readLimited } from "./voice-studio.server";

/** Everything Voice Studio can do with a sound. An answer is either the sound or a refusal with its code. */
const TYPES: Record<VoiceFormat, string> = { mp3: "audio/mpeg", ogg: "audio/ogg", wav: "audio/wav" };
export async function finished(sound: Buffer, want?: VoiceFormat): Promise<Response> {
  const kind = audioKind(sound);
  if (!kind) return error(502, "unavailable");
  if (!want || want === kind) return plain(sound, TYPES[kind], `vvvion-voice.${kind}`);
  const other = await turned(sound, want);
  return other ? plain(other, TYPES[want], `vvvion-voice.${want}`) : error(503, "unavailable");
}
const bytesOf = (value: unknown): Buffer | null => typeof value === "string" && value.length > 60 && /^[A-Za-z0-9+/]+={0,2}$/.test(value) ? Buffer.from(value, "base64") : null;
const words = (value: unknown, max: number) => typeof value === "string" ? value.replace(/[\p{Cc}\p{Cf}]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";
async function pace(userId: string, what: string, own: number, all: number): Promise<Response | null> {
  const personal = await checkChatRate(`${what}:${userId}`, own);
  if (personal !== 200) return error(personal, personal === 429 ? "limit" : "unavailable");
  const shared = await checkChatRate(`${what}:global`, all);
  return shared === 200 ? null : error(shared, shared === 429 ? "busy" : "unavailable");
}
async function soundOf(answer: Response): Promise<Buffer | Response> {
  if (!answer.ok) { await answer.body?.cancel(); return answer.status === 400 || answer.status === 422 ? error(400, "reference") : answer.status === 429 ? error(429, "busy") : error(503, "unavailable"); }
  const sound = await readLimited(answer.body, MAX_RESULT_BYTES);
  return audioKind(sound) ? sound : error(502, "unavailable");
}

type Sample = { wav: Buffer; words: string };
/** One phrase by a sample, whichever engine takes it. */
async function cloneSay(id: Cloner, engine: EngineConfig, sample: Sample, text: string, how: { speed: number; tone?: VoiceTone; lang?: string }, signal: AbortSignal): Promise<Buffer | Response> {
  const reference = sample.wav.toString("base64"), payload = { text, reference, transcript: sample.words, consent: true, provider: id };
  // Fish's supported instant clone transport is MessagePack with binary audio; never create a persistent voice.
  return soundOf(id === "elevenlabs" ? await elevenClone(engine, { ...payload, ...how }, signal)
    : id === "siliconflow" ? await siliconClone(engine, { ...payload, speed: how.speed }, signal)
      : id === "fish" ? await fetch("https://api.fish.audio/v1/tts", {
        method: "POST", redirect: "error", signal, headers: { authorization: `Bearer ${engine.key}`, "content-type": "application/msgpack", model: engine.model || "s3-pro-free" },
        body: new Uint8Array(encode({ text, references: [{ audio: sample.wav, text: sample.words }], format: "opus", opus_bitrate: 64000, latency: "balanced", ...(how.speed === 1 ? {} : { prosody: { speed: how.speed } }) })),
      })
        : id === "qwen-cloud" ? await qwenCloudAudio(qwenCloudConfig(engine.key, engine.workspace), payload, signal)
          : await fetch(workerAddress(engine)!, { method: "POST", redirect: "error", signal, headers: { authorization: `Bearer ${engine.key}`, "content-type": "application/json" }, body: JSON.stringify(payload) }));
}
/** The words of a recording, when its owner did not write them. */
async function heard(userId: string, wav: Buffer): Promise<string> {
  try { const answer = await (await import("@/lib/ai/transcribe.server")).transcribeVoice(userId, wav, "audio/wav"); return "text" in answer ? words(answer.text, 1_000) : ""; } catch { return ""; }
}
async function withWords(userId: string, engine: Cloner, sample: Sample): Promise<Sample | null> {
  if (sample.words || !NEEDS_WORDS.includes(engine)) return sample;
  const found = await heard(userId, sample.wav);
  return found ? { ...sample, words: found } : null;
}
async function chosen(wanted: unknown): Promise<{ id: Cloner; engine: EngineConfig } | null> {
  const engines = await voiceEngines();
  const id = isCloner(wanted) ? wanted : CLONERS.find((item) => engines[item]);
  const engine = id && engines[id];
  return id && engine ? { id, engine } : null;
}

/** Text with a ready voice or with a voice the person keeps. */
export async function sayWith(userId: string, input: SpeakInput, signal: AbortSignal, wanted?: unknown): Promise<Buffer | Response> {
  const own = ownVoice(input.voice);
  if (!own) { const answer = await speakReady(input, signal); return answer.status === 503 ? error(503, "unconfigured") : soundOf(answer); }
  const [sample, engine] = await Promise.all([readSample(userId, own), chosen(wanted)]);
  if (!sample) return error(404, "missing");
  if (!engine) return error(503, "unconfigured");
  const ready = await withWords(userId, engine.id, sample);
  return ready ? cloneSay(engine.id, engine.engine, ready, input.text.slice(0, MAX_CLONE_TEXT), input, signal) : error(400, "words");
}

/** A voice by a recording that came with the request. It is kept only when the person asks. */
export async function cloneOnce(userId: string, raw: unknown, signal: AbortSignal): Promise<Buffer | Response> {
  const row = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const text = words(row.text, MAX_CLONE_TEXT + 1), sound = bytesOf(row.reference);
  if (row.consent !== true || !text || text.length > MAX_CLONE_TEXT || !sound || (row.provider !== undefined && !isCloner(row.provider))) return error(400, "invalid");
  const engine = await chosen(row.provider);
  if (!engine) return error(503, "unconfigured");
  const slow = await pace(userId, "voice", 6, 30);
  if (slow) return slow;
  const taken = await plainSample(sound);
  if (!taken) return error(400, "reference");
  const sample = await withWords(userId, engine.id, { wav: taken.wav, words: words(row.transcript, 1_000) });
  if (!sample) return error(400, "words");
  const speed = Number(row.speed);
  return cloneSay(engine.id, engine.engine, sample, text, { speed: speed >= 0.7 && speed <= 1.3 ? speed : 1, tone: toneOf(row.tone), lang: langOf(row.lang) }, signal);
}

const json = (value: unknown) => Response.json(value, { headers: { "cache-control": "private, no-store" } });
const LINES = 20, TOTAL = 3_000;
/** The rest of the studio: kept voices, a talk of several voices, another voice for a recording, sounds, cleaning and a voice by its description. */
export async function voiceTool(userId: string, mode: string, row: Record<string, unknown>, signal: AbortSignal): Promise<Response> {
  const id = typeof row.id === "string" && /^[0-9a-f-]{36}$/.test(row.id) ? row.id : "", format = formatOf(row.format);
  switch (mode) {
    case "sample-add": {
      const sound = bytesOf(row.reference), name = words(row.name, 40);
      if (!sound || !name || row.consent !== true) return error(400, "invalid");
      const slow = await pace(userId, "voice-keep", 12, 200);
      if (slow) return slow;
      const taken = await plainSample(sound);
      if (!taken) return error(400, "reference");
      const made = await keepSample(userId, { ...taken, name, words: words(row.transcript, 1_000) || await heard(userId, taken.wav) });
      return made ? json({ id: made, samples: await samplesOf(userId) }) : error(409, "full");
    }
    case "sample-name": { const name = words(row.name, 40); if (!id || !name) return error(400, "invalid"); await renameSample(userId, id, name); return json({ samples: await samplesOf(userId) }); }
    case "sample-drop": if (!id) return error(400, "invalid"); await dropSample(userId, id); return json({ samples: await samplesOf(userId) });
    case "sample": { const sample = id ? await readSample(userId, id) : null; return sample ? plain(sample.wav, "audio/wav", "vvvion-sample.wav") : error(404, "missing"); }
    case "talk": {
      const lines = (Array.isArray(row.lines) ? row.lines : []).slice(0, LINES).flatMap((line) => speakInput(line) ?? []);
      if (!lines.length || lines.reduce((sum, line) => sum + line.text.length, 0) > TOTAL) return error(400, "invalid");
      const slow = await pace(userId, "voice-talk", 4, 30);
      if (slow) return slow;
      const sounds: Buffer[] = [];
      for (let at = 0; at < lines.length; at += 3) {
        const some = await Promise.all(lines.slice(at, at + 3).map((line) => sayWith(userId, line, signal)));
        for (const sound of some) { if (sound instanceof Response) return sound; sounds.push(sound); }
      }
      const whole = await joined(sounds);
      return whole ? finished(whole, format ?? "mp3") : error(503, "unavailable");
    }
  }
  const engine = (await voiceEngines()).elevenlabs;
  if (!["change", "sound", "clean", "design"].includes(mode)) return error(400, "invalid");
  if (!engine) return error(503, "unconfigured");
  const text = words(row.text, 1_000), source = mode === "change" || mode === "clean" ? bytesOf(row.audio) : null;
  if ((mode === "change" || mode === "clean") && !source) return error(400, "invalid");
  if ((mode === "sound" || mode === "design") && text.length < 3) return error(400, "invalid");
  if (mode === "change" && row.consent !== true) return error(400, "invalid");
  const slow = await pace(userId, "voice-tool", 6, 30);
  if (slow) return slow;
  const send = (path: string, body: unknown) => eleven(engine, path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal });
  if (mode === "sound") {
    const seconds = Number(row.seconds);
    const sound = await soundOf(await send("/sound-generation?output_format=mp3_44100_128", { text, ...(seconds >= 0.5 && seconds <= 30 ? { duration_seconds: seconds } : {}), ...(row.loop === true ? { loop: true, model_id: "eleven_text_to_sound_v2" } : {}) }));
    return sound instanceof Response ? sound : finished(sound, format);
  }
  if (mode === "design") {
    const answer = await send("/text-to-voice/design?output_format=mp3_44100_128", { voice_description: text, ...(words(row.say, 1_000).length >= 100 ? { text: words(row.say, 1_000) } : { auto_generate_text: true }) });
    if (!answer.ok) { await answer.body?.cancel(); return error(answer.status === 429 ? 429 : answer.status === 422 || answer.status === 400 ? 400 : 503, answer.status === 429 ? "busy" : answer.status === 422 || answer.status === 400 ? "invalid" : "unavailable"); }
    const data = await answer.json() as { previews?: { audio_base_64?: unknown }[]; text?: unknown };
    // Each variant is a recording: the person keeps the one they like, and every engine can speak with it.
    const variants = (data.previews ?? []).flatMap((item) => typeof item.audio_base_64 === "string" && item.audio_base_64.length < 6_000_000 ? [item.audio_base_64] : []).slice(0, 3);
    return variants.length ? json({ variants, words: words(data.text, 1_000) }) : error(502, "unavailable");
  }
  const speech = await speechFile(source!, mode === "clean" ? 600 : 280);
  if (!speech) return error(400, "reference");
  const form = (extra: Record<string, string> = {}) => { const body = new FormData(); body.append("audio", new File([new Uint8Array(speech)], "speech.mp3", { type: "audio/mpeg" })); for (const [name, value] of Object.entries(extra)) body.append(name, value); return body; };
  if (mode === "clean") { const sound = await soundOf(await eleven(engine, "/audio-isolation", { method: "POST", body: form(), signal })); return sound instanceof Response ? sound : finished(sound, format); }
  const change = (voice: string) => eleven(engine, `/speech-to-speech/${encodeURIComponent(voice)}?output_format=mp3_44100_128`, { method: "POST", body: form({ model_id: "eleven_multilingual_sts_v2", remove_background_noise: "true" }), signal });
  const voice = typeof row.voice === "string" ? row.voice : "", own = ownVoice(voice);
  if (own) { const sample = await readSample(userId, own); if (!sample) return error(404, "missing"); const sound = await soundOf(await withElevenVoice(engine, sample.wav.toString("base64"), signal, change)); return sound instanceof Response ? sound : finished(sound, format); }
  const ready = /^elevenlabs:(\w{8,60})$/.exec(voice)?.[1];
  if (!ready) return error(400, "invalid");
  const sound = await soundOf(await change(ready));
  return sound instanceof Response ? sound : finished(sound, format);
}
