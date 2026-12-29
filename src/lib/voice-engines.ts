/** The engines of Voice Studio and what each can do. Shared by the page, the admin panel and the server. */
export const VOICE_ENGINES = ["elevenlabs", "openai", "fish", "qwen-cloud", "qwen"] as const;
export type VoiceEngine = (typeof VOICE_ENGINES)[number];
/** "site": the voice that reads the answers of the chat aloud. */
export type SpeakEngine = "site" | "elevenlabs" | "openai";
export type ReadyVoice = { id: string; engine: SpeakEngine; name: string; note: string; preview: string };
export const CLONERS: readonly VoiceEngine[] = ["elevenlabs", "fish", "qwen-cloud", "qwen"];
export const SPEAK_MAX = 3_000;
export const SPEEDS = [0.8, 0.9, 1, 1.1, 1.2] as const;
export const ENGINE_NAMES: Record<VoiceEngine, string> = { elevenlabs: "ElevenLabs", openai: "OpenAI-совместимый", fish: "Fish Audio", "qwen-cloud": "Qwen, облако Alibaba", qwen: "Qwen3-TTS, свой сервер" };
export const isEngine = (value: unknown): value is VoiceEngine => VOICE_ENGINES.some((item) => item === value);
export const OPENAI_VOICES = ["alloy", "ash", "ballad", "cedar", "coral", "echo", "fable", "marin", "nova", "onyx", "sage", "shimmer", "verse"];

export type SpeakInput = { voice: string; text: string; speed: number };
/** "engine:name of the voice". */
export function speakInput(value: unknown): SpeakInput | null {
  if (!value || typeof value !== "object") return null;
  const { voice, text, speed } = value as Record<string, unknown>;
  if (typeof voice !== "string" || !/^(site|elevenlabs|openai):[\w .-]{1,80}$/.test(voice)) return null;
  if (typeof text !== "string" || text.trim().length < 2 || text.length > SPEAK_MAX) return null;
  return { voice, text: text.trim(), speed: SPEEDS.find((item) => item === speed) ?? 1 };
}
