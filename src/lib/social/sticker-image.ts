import { imageMime, isMoving, MAX_STICKER_BYTES } from "./sticker-packs-core";

const SIDE = 512;

/** Any PNG or WebP becomes a 512-pixel sticker; a moving one is taken as it is when it is small enough. */
export async function stickerFile(file: Blob): Promise<string> {
  let bytes = new Uint8Array(await file.arrayBuffer());
  if (!imageMime(bytes)) throw new Error("Подходят картинки PNG и WebP");
  if (!isMoving(bytes)) {
    const image = await createImageBitmap(file);
    const scale = Math.min(1, SIDE / Math.max(image.width, image.height));
    if (scale < 1 || bytes.length > 150_000) {
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
      const small = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.9));
      // Safari answers with PNG when it cannot write WebP: that is a sticker too.
      if (small && small.size < bytes.length) bytes = new Uint8Array(await small.arrayBuffer());
    }
    image.close();
  }
  if (bytes.length > MAX_STICKER_BYTES) throw new Error(isMoving(bytes) ? "Анимированный стикер больше 512 КБ" : "Стикер больше 512 КБ");
  let text = "";
  for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(text);
}
