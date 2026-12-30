export const DISK_ID = /^[A-Za-z0-9_-]{16,64}$/;

const SITE = /^(?:www\.)?vvvion\.space$/;

export function diskPath(id: string): string {
  return `/api/disk/${id}`;
}

export function isDiskPath(value: string): boolean {
  return /^\/api\/disk\/[A-Za-z0-9_-]{16,64}$/.test(value);
}

/** A disk file as stored in a chat: a site path, or the same path on vvvion.space. */
export function asDiskPath(value: string): string | null {
  if (isDiskPath(value)) return value;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.search || parsed.hash) return null;
    if (!SITE.test(parsed.hostname)) return null;
    return isDiskPath(parsed.pathname) ? parsed.pathname : null;
  } catch {
    return null;
  }
}

/** A file of a conversation: made by the assistant (the Disk) or attached by the person. */
export function asChatFilePath(value: string): string | null {
  const disk = asDiskPath(value);
  if (disk) return disk;
  const path = value.replace(/^https:\/\/(?:www\.)?vvvion\.space(?=\/)/, "");
  return /^\/api\/circle-file\/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(path) ? path : null;
}

/** Both readers may be asked for the same file: the Disk hands an attachment over to the reader of chats. */
function mentionedDisk(value: unknown, id: string): boolean {
  return typeof value === "string" && asChatFilePath(value.split("?")[0] || "")?.endsWith(`/${id}`) === true;
}

/** True when this shared snapshot points at that disk file. */
export function shareReferencesDisk(messages: unknown, id: string): boolean {
  if (!DISK_ID.test(id) || !Array.isArray(messages)) return false;
  const lists = (rows: unknown, key: string) => Array.isArray(rows) && rows.some((row) => row && typeof row === "object" && mentionedDisk((row as Record<string, unknown>)[key], id));
  for (const item of messages) {
    if (!item || typeof item !== "object") continue;
    const raw = item as { imageUrl?: unknown; files?: unknown; task?: { files?: unknown; steps?: unknown } | null };
    if (mentionedDisk(raw.imageUrl, id) || lists(raw.files, "url") || lists(raw.task?.files, "url") || lists(raw.task?.steps, "image")) return true;
  }
  return false;
}

/** Chat-share capability: ?c= on the file, or the page /s/<token> that asked for it. */
export function chatShareToken(requestUrl: string, referer: string | null): string {
  let current: URL;
  try {
    current = new URL(requestUrl);
  } catch {
    return "";
  }
  const query = current.searchParams.get("c") || "";
  if (DISK_ID.test(query)) return query;
  if (!referer) return "";
  try {
    const from = new URL(referer);
    if (from.origin !== current.origin) return "";
    const match = /^\/s\/([A-Za-z0-9_-]{16,64})\/?$/.exec(from.pathname);
    const token = match?.[1] || "";
    return DISK_ID.test(token) ? token : "";
  } catch {
    return "";
  }
}

export function withChatShare(url: string, token: string): string {
  const path = asChatFilePath(url);
  if (!path || !DISK_ID.test(token)) return url;
  return `${path}?c=${token}`;
}

/** URL an <img> may use. Disk files stay on this site; a chat share may add ?c=. */
export function loadableImageUrl(url?: string): string {
  if (!url) return "";
  const cut = url.indexOf("?");
  const path = cut === -1 ? url : url.slice(0, cut);
  if (asChatFilePath(path) === path) {
    if (cut === -1) return path;
    const query = url.slice(cut);
    return /^\?c=[A-Za-z0-9_-]{16,64}$/.test(query) ? `${path}${query}` : "";
  }
  if (url.startsWith("data:image/") && url.length < 2_800_000) return url;
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "https:") return parsed.toString();
  } catch {
    return "";
  }
  return "";
}
