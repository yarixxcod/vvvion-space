import { getSql } from "@/lib/db";
import { publicFetch } from "@/lib/security/net-guard";
import { PHOTO_HOSTS } from "./sources";
import { photoAddresses, WIKI_AGENT } from "./wiki";

const LIMIT = 1_500_000, AGAIN = "30 minutes";
const pending = new Map<string, Promise<Picture | null>>();
type Picture = { bytes: Uint8Array; type: string };

/** The address of a photo on the site. The mark changes with the photo, so a browser may keep it for long. */
export const artistPhotoPath = (key: string, at: string) => `/api/music/artist?key=${encodeURIComponent(key)}${at && at !== "0" ? `&v=${at}` : ""}`;

export function pictureType(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  const word = (from: number) => String.fromCharCode(...bytes.subarray(from, from + 4));
  return bytes.length > 12 && word(0) === "RIFF" && word(8) === "WEBP" ? "image/webp" : "";
}

/** A picture an administrator chose: the browser has already made it small. */
export function chosenPicture(value: unknown): string {
  if (typeof value !== "string" || !value) return "";
  const data = /^data:image\/(?:jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value)?.[1];
  if (!data || data.length > 3_000_000 || !pictureType(Buffer.from(data.slice(0, 64), "base64"))) throw new Error("Картинка не подошла. Выберите JPG, PNG или WebP");
  return data;
}

async function take(address: string): Promise<Picture | null> {
  const res = await publicFetch(address, { signal: AbortSignal.timeout(9_000), headers: { accept: "image/jpeg,image/png,image/webp", "user-agent": WIKI_AGENT } }, { hops: 3, allowHosts: PHOTO_HOSTS, timeoutMs: 9_000 });
  if (!res.ok || !res.body || Number(res.headers.get("content-length") ?? 0) > LIMIT) { await res.body?.cancel().catch(() => undefined); return null; }
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = res.body.getReader();
  try {
    while (true) { const next = await reader.read(); if (next.done) break; size += next.value.byteLength; if (size > LIMIT) return null; chunks.push(next.value); }
  } finally { await reader.cancel().catch(() => undefined); }
  const bytes = new Uint8Array(Buffer.concat(chunks));
  const type = pictureType(bytes);
  return type ? { bytes, type } : null;
}

/** Kept in our table after the first look. When no address opens, nobody is asked again for half an hour. */
export async function artistPhoto(key: string): Promise<Picture | null> {
  const sql = await getSql();
  const [row] = await sql<{ photo: string; photo_type: string; image: string; spare: string[]; photo_big: boolean; rest: boolean }>`
    select photo, photo_type, image, spare, photo_big, coalesce(photo_at > now() - ${AGAIN}::interval, false) as rest from music_artists where key = ${key}`;
  if (row?.photo) {
    // Photos kept before were half the size: a bigger one takes the place behind the scenes.
    if (!row.photo_big && row.image && row.image !== "own" && !grown.has(key) && pending.size < 4) { grown.add(key); void takePhoto(key, row, true).catch(() => null); }
    return { bytes: Buffer.from(row.photo, "base64"), type: row.photo_type || "image/jpeg" };
  }
  if (!row?.image || row.rest) return null;
  return takePhoto(key, row, false);
}

/** One attempt for a bigger photo in the life of the server. */
const grown = new Set<string>();
async function takePhoto(key: string, row: { image: string; spare: string[] }, again: boolean): Promise<Picture | null> {
  const sql = await getSql();
  const running = pending.get(key);
  if (running) return running;
  if (pending.size >= 12) return null;
  const job = (async () => {
    let found: Picture | null = null;
    for (const address of [row.image, ...(Array.isArray(row.spare) ? row.spare : [])].flatMap(photoAddresses).slice(0, 9)) { found = await take(address).catch(() => null); if (found) break; }
    const text = found ? Buffer.from(found.bytes).toString("base64") : "";
    if (!again) await sql`update music_artists set photo = ${text}, photo_type = ${found?.type ?? ""}, photo_at = now(), photo_big = ${Boolean(found)} where key = ${key} and photo = ''`;
    else if (found) await sql`update music_artists set photo = ${text}, photo_type = ${found.type}, photo_at = now(), photo_big = true where key = ${key} and image <> 'own'`;
    if (!found) console.warn("[music] no photo", key.slice(0, 60));
    return found;
  })().finally(() => pending.delete(key));
  pending.set(key, job);
  return job;
}

export function pictureResponse(picture: Picture | null, marked: boolean): Response {
  if (!picture) return new Response(null, { status: 404, headers: { "cache-control": "private, max-age=300" } });
  return new Response(picture.bytes as BodyInit, { headers: {
    "content-type": picture.type, "content-length": String(picture.bytes.byteLength), "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; sandbox",
    "cache-control": marked ? "public, max-age=2592000, immutable" : "public, max-age=3600",
  } });
}
