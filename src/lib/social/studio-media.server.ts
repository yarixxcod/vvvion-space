import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { MAIN_ORIGIN } from "@/lib/site-hosts";
import { configuredVvvionS3 } from "@/lib/storage/vvvion-s3.server";

/** Clips and frames as files: what the gateways may read, the last frame of a clip, a cover and the joining of scenes. */
export const clipKey = (id: string) => `vvvion-studio/${id}.mp4`;
export const CLIP_MAX = 96 * 1024 * 1024;

const secret = () => process.env.BETTER_AUTH_SECRET?.trim() || "vvvion-local-studio";
const mark = (id: string, until: number) => createHmac("sha256", secret()).update(`studio:${id}:${until}`).digest("base64url").slice(0, 32);
/** An address a gateway can read one clip by, for two hours. */
export function clipLink(id: string) { const until = Date.now() + 2 * 3_600_000; return `${MAIN_ORIGIN}/api/studio/${id}?until=${until}&sign=${mark(id, until)}`; }
export function clipLinkOk(id: string, query: URLSearchParams) {
  const until = Number(query.get("until")), sign = Buffer.from(query.get("sign") ?? ""), own = Buffer.from(mark(id, until));
  return Number.isSafeInteger(until) && until > Date.now() && until < Date.now() + 3 * 3_600_000 && sign.length === own.length && timingSafeEqual(sign, own);
}

/** Frames for gateways that take only addresses. They live in memory for half an hour. */
const frames = new Map<string, { bytes: Buffer; mime: string; until: number }>();
export function frameLink(data: string): string {
  if (data.startsWith("https://")) return data;
  const [head, body] = data.split(",", 2), now = Date.now();
  for (const [key, item] of frames) if (item.until < now) frames.delete(key);
  let total = 0;
  for (const item of frames.values()) total += item.bytes.length;
  for (const [key, item] of frames) { if (total < 40_000_000) break; total -= item.bytes.length; frames.delete(key); }
  const id = randomUUID();
  frames.set(id, { bytes: Buffer.from(body, "base64"), mime: /^data:([^;]+)/.exec(head)?.[1] ?? "image/jpeg", until: now + 30 * 60_000 });
  return `${MAIN_ORIGIN}/api/studio/frame-${id}`;
}
export function frameFile(name: string): Response | null {
  const item = frames.get(name.replace(/^frame-/, "").replace(/\.\w+$/, ""));
  if (!item || item.until < Date.now()) return null;
  return new Response(new Uint8Array(item.bytes), { headers: { "content-type": item.mime, "content-length": String(item.bytes.length), "cache-control": "no-store", "x-content-type-options": "nosniff" } });
}

export async function storedClip(id: string): Promise<Buffer | null> {
  const s3 = configuredVvvionS3();
  if (!s3) return null;
  const object = await s3.client.send(new GetObjectCommand({ Bucket: s3.bucket, Key: clipKey(id) }), { abortSignal: AbortSignal.timeout(120_000) });
  if (!object.Body || Number(object.ContentLength ?? 0) > CLIP_MAX) return null;
  return Buffer.from(await object.Body.transformToByteArray());
}

// The server is small: the pictures and the joining go one after another.
let line: Promise<unknown> = Promise.resolve();
function inLine<T>(work: () => Promise<T>): Promise<T> { const next = line.then(work, work); line = next.catch(() => undefined); return next; }
function ffmpeg(args: string[], ms: number): Promise<boolean> {
  return new Promise((resolve) => {
    const child = spawn("ffmpeg", ["-hide_banner", "-loglevel", "error", "-nostdin", "-y", "-protocol_whitelist", "file", "-threads", "1", ...args], { stdio: "ignore", shell: false });
    const timer = setTimeout(() => child.kill("SIGKILL"), ms);
    child.on("error", () => { clearTimeout(timer); resolve(false); });
    child.on("close", (code) => { clearTimeout(timer); resolve(code === 0); });
  });
}
async function inFolder<T>(work: (folder: string) => Promise<T>): Promise<T> {
  const folder = await mkdtemp(join(tmpdir(), "vvvion-clip-"));
  try { return await work(folder); } finally { await rm(folder, { recursive: true, force: true }); }
}

/** The picture a clip ends with, as a data URL: the next clip begins with it. */
export async function lastFrameOf(clip: Buffer): Promise<string | null> {
  return inLine(() => inFolder(async (folder) => {
    const from = join(folder, "clip.mp4"), to = join(folder, "last.jpg");
    await writeFile(from, clip, { mode: 0o600 });
    if (!(await ffmpeg(["-sseof", "-0.6", "-i", from, "-map", "0:v:0", "-vf", "scale='min(1280,iw)':'min(1280,ih)':force_original_aspect_ratio=decrease", "-q:v", "3", "-update", "1", to], 30_000))) return null;
    const bytes = await readFile(to).catch(() => null);
    return bytes?.length ? `data:image/jpeg;base64,${bytes.toString("base64")}` : null;
  }));
}

/** Clips of one size, one after another, without a new encoding. */
export async function joinClips(clips: Buffer[]): Promise<Buffer | null> {
  return inLine(() => inFolder(async (folder) => {
    for (const [index, clip] of clips.entries()) await writeFile(join(folder, `${index}.mp4`), clip, { mode: 0o600 });
    const list = join(folder, "list.txt"), to = join(folder, "all.mp4");
    await writeFile(list, clips.map((_, index) => `file '${join(folder, `${index}.mp4`)}'`).join("\n"));
    if (!(await ffmpeg(["-f", "concat", "-safe", "0", "-i", list, "-map", "0:v:0", "-map", "0:a:0?", "-c", "copy", "-movflags", "+faststart", to], 60_000))) return null;
    const bytes = await readFile(to).catch(() => null);
    return bytes && bytes.length > 1_000 && bytes.length <= CLIP_MAX ? bytes : null;
  }));
}

const COVERS = join(tmpdir(), "vvvion-studio-covers");
/** A small picture of a clip for the lists. */
export async function clipCover(id: string, read: () => Promise<Buffer | null>): Promise<Buffer | null> {
  const kept = join(COVERS, `${id}.jpg`);
  const ready = await readFile(kept).catch(() => null);
  if (ready) return ready;
  return inLine(async () => {
    const twice = await readFile(kept).catch(() => null);
    if (twice) return twice;
    const clip = await read();
    if (!clip) return null;
    return inFolder(async (folder) => {
      const from = join(folder, "clip.mp4"), to = join(folder, "cover.jpg");
      await writeFile(from, clip, { mode: 0o600 });
      if (!(await ffmpeg(["-i", from, "-map", "0:v:0", "-frames:v", "1", "-vf", "scale='min(560,iw)':'min(560,ih)':force_original_aspect_ratio=decrease", "-q:v", "4", to], 20_000))) return null;
      const bytes = await readFile(to).catch(() => null);
      if (!bytes) return null;
      await mkdir(COVERS, { recursive: true, mode: 0o700 });
      // The folder of a letter and the folder of covers may lie on different disks, so the bytes are written anew.
      const near = join(COVERS, `${id}.${randomUUID()}`);
      await writeFile(near, bytes, { mode: 0o600 });
      await rename(near, kept);
      const all = await readdir(COVERS);
      if (all.length > 600) {
        const aged = await Promise.all(all.map(async (name) => ({ name, at: (await stat(join(COVERS, name)).catch(() => null))?.mtimeMs ?? 0 })));
        for (const { name } of aged.sort((a, b) => a.at - b.at).slice(0, all.length - 500)) await rm(join(COVERS, name), { force: true });
      }
      return bytes;
    });
  });
}
