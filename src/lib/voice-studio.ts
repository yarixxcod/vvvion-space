export const MAX_REFERENCE_BYTES = 4 * 1024 * 1024;
export const MAX_TEXT = 500;
export const MAX_BODY_BYTES = Math.ceil(MAX_REFERENCE_BYTES / 3) * 4 + 16_384;
export const MAX_RESULT_BYTES = 8 * 1024 * 1024;

export function audioKind(bytes: Uint8Array): "wav" | "ogg" | "mp3" | null {
  const ascii = (start: number, end: number) => String.fromCharCode(...bytes.subarray(start, end));
  if (bytes.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WAVE") return "wav";
  if (bytes.length >= 27 && ascii(0, 4) === "OggS") return "ogg";
  if (
    bytes.length >= 10 &&
    (ascii(0, 3) === "ID3" || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0))
  )
    return "mp3";
  return null;
}
export function validateVoiceInput(value: unknown) {
  if (!value || typeof value !== "object") return null;
  const { text, transcript, reference, consent, provider } = value as Record<string, unknown>;
  if (
    (provider !== "qwen" && provider !== "fish" && provider !== "qwen-cloud" && provider !== "elevenlabs") ||
    consent !== true ||
    typeof text !== "string" ||
    !text.trim() ||
    text.length > MAX_TEXT ||
    typeof transcript !== "string" ||
    transcript.length > 1000 ||
    typeof reference !== "string" ||
    reference.length > Math.ceil(MAX_REFERENCE_BYTES / 3) * 4 ||
    reference.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(reference)
  )
    return null;
  let bytes: Uint8Array;
  try {
    bytes = Uint8Array.from(atob(reference), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
  if (bytes.length > MAX_REFERENCE_BYTES || !audioKind(bytes)) return null;
  if (
    (provider !== "qwen" && !canonicalFishWav(bytes)) ||
    (provider === "fish" && !transcript.trim())
  )
    return null;
  return { text: text.trim(), transcript: transcript.trim(), reference, consent: true, provider: provider as "qwen" | "fish" | "qwen-cloud" | "elevenlabs" };
}

export function canonicalFishWav(bytes: Uint8Array) {
  if (bytes.length < 44 || audioKind(bytes) !== "wav") return false;
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (i: number) => String.fromCharCode(...bytes.slice(i, i + 4));
  const n = bytes.length - 44;
  return (
    d.getUint32(4, true) === bytes.length - 8 &&
    tag(12) === "fmt " &&
    d.getUint32(16, true) === 16 &&
    d.getUint16(20, true) === 1 &&
    d.getUint16(22, true) === 1 &&
    d.getUint32(24, true) === 24000 &&
    d.getUint32(28, true) === 48000 &&
    d.getUint16(32, true) === 2 &&
    d.getUint16(34, true) === 16 &&
    tag(36) === "data" &&
    d.getUint32(40, true) === n &&
    n % 2 === 0 &&
    n >= 3 * 48000 &&
    n <= 30 * 48000
  );
}
