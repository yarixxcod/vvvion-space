/** What the player shows about a track. Read from the file once and then kept in the browser. */
import { loadTags, onTagsDropped } from "@/lib/music/load";
import { coverUrl, type MusicTags } from "@/lib/music/tags";

export type TrackInfo = Omit<MusicTags, "cover"> & { cover: string | null; tint: string };

const DB = "vvvion-music";
const STORE = "tags";
const KEEP = 600;
const PARALLEL = 3;
const memory = new Map<string, Promise<TrackInfo>>();
const line: Array<() => void> = [];
let running = 0;
let base: Promise<IDBDatabase | null> | null = null;

/** The address without the preview token: it must not be written down. */
export function plainSrc(src: string): string {
  if (!src.startsWith("/")) return src;
  const [path = "", query = ""] = src.split("?");
  const params = new URLSearchParams(query);
  params.delete("t");
  const left = params.toString();
  return left ? `${path}?${left}` : path;
}

function open(): Promise<IDBDatabase | null> {
  base ??= new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE).createIndex("at", "at");
      request.onsuccess = () => {
        request.result.onversionchange = () => { request.result.close(); base = null; };
        resolve(request.result);
      };
      request.onerror = request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return base;
}

async function saved(key: string): Promise<TrackInfo | null> {
  const db = await open();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const request = db.transaction(STORE).objectStore(STORE).get(key);
      request.onsuccess = () => resolve((request.result as { info?: TrackInfo } | undefined)?.info ?? null);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function save(key: string, info: TrackInfo) {
  const db = await open();
  if (!db) return;
  try {
    const store = db.transaction(STORE, "readwrite").objectStore(STORE);
    store.put({ info, at: Date.now() }, key);
    const count = store.count();
    count.onsuccess = () => {
      let extra = count.result - KEEP;
      if (extra <= 0) return;
      const cursor = store.index("at").openCursor();
      cursor.onsuccess = () => { if (cursor.result && extra-- > 0) { cursor.result.delete(); cursor.result.continue(); } };
    };
  } catch { /* a full or private storage: the file is read again next time */ }
}

/** A cover fit for the screen (the file may hold megabytes) and its main colour for the background. */
async function picture(cover: MusicTags["cover"]): Promise<{ cover: string | null; tint: string }> {
  if (!cover || cover.bytes.length < 32) return { cover: null, tint: "" };
  try {
    const image = await createImageBitmap(new Blob([new Uint8Array(cover.bytes)], { type: cover.mime.startsWith("image/") ? cover.mime : "image/jpeg" }));
    const scale = Math.min(1, 640 / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const pen = canvas.getContext("2d");
    if (!pen) throw new Error("canvas");
    pen.drawImage(image, 0, 0, canvas.width, canvas.height);
    const dot = document.createElement("canvas");
    dot.width = dot.height = 16;
    const small = dot.getContext("2d");
    small?.drawImage(image, 0, 0, 16, 16);
    image.close();
    return { cover: canvas.toDataURL("image/jpeg", 0.86), tint: small ? tintOf(small.getImageData(0, 0, 16, 16).data) : "" };
  } catch {
    return { cover: coverUrl(cover), tint: "" };
  }
}

/** The average colour weighted by saturation, darkened so that white text stays readable. */
export function tintOf(pixels: ArrayLike<number>): string {
  let red = 0, green = 0, blue = 0, total = 0;
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    const r = pixels[i]!, g = pixels[i + 1]!, b = pixels[i + 2]!;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const weight = 0.05 + (max ? (max - min) / max : 0) * (max / 255);
    red += r * weight; green += g * weight; blue += b * weight; total += weight;
  }
  if (!total) return "";
  const rgb = [red / total, green / total, blue / total];
  const light = (0.2126 * rgb[0]! + 0.7152 * rgb[1]! + 0.0722 * rgb[2]!) / 255;
  const scale = light > 0.32 ? 0.32 / light : 1;
  return `rgb(${rgb.map((value) => Math.round(value * scale)).join(" ")})`;
}

async function read(src: string, name: string): Promise<TrackInfo> {
  const key = plainSrc(src);
  const keep = !src.startsWith("blob:");
  const old = keep ? await saved(key) : null;
  if (old) return old;
  if (running >= PARALLEL) await new Promise<void>((resolve) => line.push(resolve));
  running += 1;
  try {
    const { cover, ...rest } = await loadTags(src, name);
    const info = { ...rest, ...(await picture(cover)) };
    if (keep) void save(key, info);
    return info;
  } finally {
    running -= 1;
    line.shift()?.();
  }
}

export function trackInfo(src: string, name: string): Promise<TrackInfo> {
  const hit = memory.get(src);
  if (hit) return hit;
  const job = read(src, name);
  memory.set(src, job);
  job.catch(() => memory.delete(src));
  if (memory.size > 200) memory.delete(memory.keys().next().value!);
  return job;
}

function dropTrackInfo(src: string) {
  const path = src.split("?")[0];
  for (const key of memory.keys()) if (key.split("?")[0] === path) memory.delete(key);
}

onTagsDropped(dropTrackInfo);

/** Leaving the account leaves nothing about its music in this browser. */
export async function forgetMusic() {
  memory.clear();
  (await open())?.close();
  base = null;
  await new Promise<void>((resolve) => {
    try {
      const request = indexedDB.deleteDatabase(DB);
      request.onsuccess = request.onerror = request.onblocked = () => resolve();
    } catch {
      resolve();
    }
  });
}
