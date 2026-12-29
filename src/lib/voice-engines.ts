/** The engines of Voice Studio and what each can do. Shared by the page, the admin panel and the server. */
export const VOICE_ENGINES = ["elevenlabs", "fish", "siliconflow", "qwen-cloud", "qwen", "openai"] as const;
export type VoiceEngine = (typeof VOICE_ENGINES)[number];
/** "site": the voice that reads the answers of the chat aloud. */
export type SpeakEngine = "site" | "elevenlabs" | "openai";
export type Cloner = Exclude<VoiceEngine, "openai">;
export type ReadyVoice = { id: string; engine: SpeakEngine; name: string; note: string; preview: string };
/** In the order they are offered: the closest voice first. */
export const CLONERS: readonly Cloner[] = ["elevenlabs", "fish", "siliconflow", "qwen-cloud", "qwen"];
export const isCloner = (value: unknown): value is Cloner => CLONERS.some((item) => item === value);
/** Without the words of the recording these engines do not start; the server recognises them by itself when it can. */
export const NEEDS_WORDS: readonly Cloner[] = ["fish", "siliconflow"];
export const SPEAK_MAX = 3_000;
export const SPEEDS = [0.8, 0.9, 1, 1.1, 1.2] as const;
export const ENGINE_NAMES: Record<VoiceEngine, string> = { elevenlabs: "ElevenLabs", openai: "OpenAI-совместимый", fish: "Fish Audio", siliconflow: "SiliconFlow", "qwen-cloud": "Qwen, облако Alibaba", qwen: "Qwen3-TTS, свой сервер" };
export const isEngine = (value: unknown): value is VoiceEngine => VOICE_ENGINES.some((item) => item === value);
export const OPENAI_VOICES = ["alloy", "ash", "ballad", "cedar", "coral", "echo", "fable", "marin", "nova", "onyx", "sage", "shimmer", "verse"];

export type VoiceFormat = "mp3" | "wav" | "ogg";
/** How a voice behaves, from 0 to 1. Only ElevenLabs understands them, the rest speak as they can. */
export type VoiceTone = { stability: number; similarity: number; style: number };
export type SpeakInput = { voice: string; text: string; speed: number; tone?: VoiceTone; lang?: string; format?: VoiceFormat };
export const formatOf = (value: unknown): VoiceFormat | undefined => (["mp3", "wav", "ogg"] as const).find((item) => item === value);
export const langOf = (value: unknown): string | undefined => typeof value === "string" && /^[a-z]{2}$/.test(value) ? value : undefined;
export function toneOf(value: unknown): VoiceTone | undefined {
  if (!value || typeof value !== "object") return undefined;
  const part = (name: string, usual: number) => { const n = Number((value as Record<string, unknown>)[name]); return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : usual; };
  return { stability: part("stability", 0.5), similarity: part("similarity", 0.75), style: part("style", 0) };
}
/** A voice the person keeps: "own:<id>". */
export const ownVoice = (voice: string): string | null => /^own:([0-9a-f-]{36})$/.exec(voice)?.[1] ?? null;
/** "engine:name of the voice". */
export function speakInput(value: unknown): SpeakInput | null {
  if (!value || typeof value !== "object") return null;
  const { voice, text, speed, tone, lang, format } = value as Record<string, unknown>;
  if (typeof voice !== "string" || !/^(site|elevenlabs|openai|own):[\w .-]{1,80}$/.test(voice)) return null;
  if (typeof text !== "string" || text.trim().length < 2 || text.length > SPEAK_MAX) return null;
  return { voice, text: text.trim(), speed: SPEEDS.find((item) => item === speed) ?? 1, tone: toneOf(tone), lang: langOf(lang), format: formatOf(format) };
}
