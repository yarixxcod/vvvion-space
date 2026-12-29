/** Recordings of any kind, video too: the server takes the sound out of them. */
export const MAX_WIDE_BYTES = Math.ceil((12 * 1024 * 1024) / 3) * 4 + 32_768;
export const MAX_CLONE_TEXT = 2_000;
export const MAX_RESULT_BYTES = 24 * 1024 * 1024;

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
