/** Files taken in one go on a phone. */
export const PICK_MAX = 10;

const MEDIA = /^(?:image|video)\//;
const parts = (accept: string) => accept.split(",").map((item) => item.trim()).filter(Boolean);

/** What to ask the phone for when the person wants the gallery, or null when media does not fit here. */
export function galleryAccept(accept: string): string | null {
  const list = parts(accept);
  if (!list.length || list.includes("*/*")) return "image/*,video/*";
  const media = list.filter((item) => MEDIA.test(item));
  return media.length ? media.join(",") : null;
}

/** A media-only list opens the photo picker, so one neutral type keeps the file manager. */
export function filesAccept(accept: string): string {
  const list = parts(accept);
  if (!list.length || list.includes("*/*")) return "*/*";
  return list.every((item) => MEDIA.test(item)) ? [...list, "application/octet-stream"].join(",") : list.join(",");
}
