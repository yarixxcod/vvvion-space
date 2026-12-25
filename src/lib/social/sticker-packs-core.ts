export const MAX_PACKS = 30;
export const MAX_PACK_STICKERS = 120;
export const MAX_STICKER_BYTES = 512 * 1024;
export type OwnSticker = { id: string; code: string; url: string };
export type StickerPackView = { id: string; title: string; mine: boolean; added: boolean; author: string; items: OwnSticker[] };

export const packTitle = (value: unknown) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, 40) : "");

/** By the bytes, not by the name of the file. */
export function imageMime(bytes: Uint8Array): "image/png" | "image/webp" | null {
  const text = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (bytes.length > 32 && bytes[0] === 0x89 && text(1, 4) === "PNG" && text(12, 16) === "IHDR") return "image/png";
  if (bytes.length > 32 && text(0, 4) === "RIFF" && text(8, 12) === "WEBP") return "image/webp";
  return null;
}

/** A moving WebP must stay as it is: drawing it on a canvas keeps only one frame. */
export function isMoving(bytes: Uint8Array): boolean {
  if (imageMime(bytes) === "image/webp") return String.fromCharCode(...bytes.subarray(12, 16)) === "VP8X" && ((bytes[20] ?? 0) & 2) !== 0;
  if (imageMime(bytes) !== "image/png") return false;
  for (let at = 8; at + 12 < bytes.length;) {
    const size = ((bytes[at]! << 24) | (bytes[at + 1]! << 16) | (bytes[at + 2]! << 8) | bytes[at + 3]!) >>> 0;
    const name = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    if (name === "acTL") return true;
    if (name === "IDAT") return false;
    at += size + 12;
  }
  return false;
}
