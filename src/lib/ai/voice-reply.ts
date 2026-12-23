export type { VoiceTone } from "./question-like.ts";

export const VOICE_REPLY_PROMPT = "В текущем чате пользователь разрешил редкие синтетические голосовые сообщения. Самостоятельно выбирай, когда голос естественнее текста: тёплая поддержка, короткий ответ на шутку, поздравление, дружеское приветствие, эмоциональная или задумчивая реплика, либо явная просьба ответить голосом. На обычные информационные вопросы, инструкции, таблицы, код, юридические, финансовые, медицинские и конфиденциальные темы всегда отвечай текстом. Не повторяй голосовые подряд без явной просьбы; не обещай, что ты человек, или что физически записал звук. Для голосового ответа напиши обычный естественный текст не более 400 символов, без Markdown, ссылок и служебных данных, и начни ответ с отдельной первой строки, где стоит ровно одна метка [[voice:warm]], [[voice:cheerful]], [[voice:calm]] или [[voice:thoughtful]] по контексту; со следующей строки идёт сам текст. Человек получит только голосовое, поэтому не пиши, что текст ниже или что ты отвечаешь голосом. Не совмещай её с меткой реакции и не объясняй метку. В JSON-адаптере метка находится внутри поля answer. Во всех прочих случаях не добавляй метку.";

export function voiceReplyInput(raw: string): string | null {
  const text = raw.trim();
  // Never silently read only part of a long answer, code, a list, credentials or a URL.
  if (text.length < 3 || text.length > 400 || /(?:https?:\/\/|www\.|\x60|\[\[|\]\(|[<>]|(?:^|\n)\s*(?:[-*#]|\d+[.)])\s|\|.*\||(?:^|[^\p{L}\p{N}_])(?:password|api[_ -]?key|Bearer|парол[ья]|токен)(?:$|[^\p{L}\p{N}_]))/imu.test(text)) return null;
  return text.replace(/\s+/g, " ");
}

export function isOggOpus(bytes: Uint8Array): boolean {
  // Ogg BOS page with an Opus identification header. Do not trust the provider MIME.
  if (bytes.length < 48 || bytes[0] !== 79 || bytes[1] !== 103 || bytes[2] !== 103 || bytes[3] !== 83 ||
      bytes[4] !== 0 || !(bytes[5]! & 2)) return false;
  const pageSegments = bytes[26]!;
  const start = 27 + pageSegments;
  if (!pageSegments || bytes.length < start + 19 || bytes[27]! < 19) return false;
  if (new TextDecoder().decode(bytes.subarray(start, start + 8)) !== "OpusHead") return false;
  // Reject header-only/truncated output and overlong audio, including providers
  // that incorrectly label a partial Ogg container as a successful response.
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const serial = view.getUint32(14, true);
  let at = 0;
  let ended = false;
  while (at < bytes.length) {
    if (ended || at + 27 > bytes.length || view.getUint32(at, false) !== 0x4f676753 ||
        bytes[at + 4] !== 0 || view.getUint32(at + 14, true) !== serial) return false;
    const count = bytes[at + 26]!;
    if (at + 27 + count > bytes.length) return false;
    let page = 27 + count;
    for (let i = 0; i < count; i++) page += bytes[at + 27 + i]!;
    if (at + page > bytes.length) return false;
    ended = Boolean(bytes[at + 5]! & 4);
    if (ended) {
      const granule = view.getBigUint64(at + 6, true);
      if (granule === 0n || granule > 5_760_312n) return false;
    }
    at += page;
  }
  return ended;
}

export type VoiceReplyMode = "off" | "auto";
function preferenceKey(userId: string) { return `vvvion.voice.replies.${encodeURIComponent(userId)}`; }
export function readVoiceReplies(userId?: string | null): VoiceReplyMode {
  if (!userId) return "off";
  try { return localStorage.getItem(preferenceKey(userId)) === "auto" ? "auto" : "off"; }
  catch { return "off"; }
}
export function writeVoiceReplies(userId: string, value: VoiceReplyMode): void {
  if (!userId || (value !== "auto" && value !== "off")) return;
  try { localStorage.setItem(preferenceKey(userId), value); } catch { /* unavailable storage */ }
  if (typeof window !== "undefined") window.dispatchEvent(new Event(CHANGED));
}
const CHANGED = "vvvion:voice-replies";
/** Calls back at once and after every change. */
export function watchVoiceReplies(update: () => void): () => void {
  update();
  window.addEventListener(CHANGED, update);
  window.addEventListener("storage", update);
  return () => {
    window.removeEventListener(CHANGED, update);
    window.removeEventListener("storage", update);
  };
}
