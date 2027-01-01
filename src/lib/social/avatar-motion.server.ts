import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MOTION_SECONDS } from "./avatar-motion.ts";

const SIDE = 400;
/** What is kept in the database: ten seconds at this size and rate never come near it. */
const MOST = 1_900_000;

/** By the first bytes, not by the name: a GIF, an MP4 or MOV, a WebM. */
export function movingKind(bytes: Uint8Array): "gif" | "mov" | "matroska" | null {
  const text = Buffer.from(bytes.subarray(0, 12)).toString("latin1");
  if (/^GIF8[79]a/.test(text)) return "gif";
  if (text.slice(4, 8) === "ftyp") return "mov";
  return text.startsWith("\x1a\x45\xdf\xa3") ? "matroska" : null;
}

function ffmpeg(args: string[], ms: number): Promise<boolean> {
  return new Promise((resolve) => {
    const child = spawn("ffmpeg", ["-hide_banner", "-loglevel", "error", "-nostdin", "-y", ...args], { stdio: "ignore", shell: false });
    const timer = setTimeout(() => child.kill("SIGKILL"), ms);
    child.on("error", () => { clearTimeout(timer); resolve(false); });
    child.on("close", (code) => { clearTimeout(timer); resolve(code === 0); });
  });
}

// The server is small: one clip is made at a time, the others wait.
let turn: Promise<unknown> = Promise.resolve();

/** The middle square of the clip without sound, and its first frame as a photo. Null: it is not a clip that can be read. */
export function makeMotion(bytes: Uint8Array): Promise<{ clip: Buffer; still: Buffer } | null> {
  const mine = turn.then(() => convert(bytes), () => convert(bytes));
  turn = mine.catch(() => undefined);
  return mine;
}

async function convert(bytes: Uint8Array) {
  const kind = movingKind(bytes);
  if (!kind) return null;
  const folder = await mkdtemp(join(tmpdir(), "vvvion-face-"));
  try {
    const from = join(folder, "in"), to = join(folder, "out.mp4"), still = join(folder, "still.jpg");
    await writeFile(from, bytes, { mode: 0o600 });
    const made = await ffmpeg(["-protocol_whitelist", "file", "-f", kind, "-max_pixels", "36000000", "-threads", "1", "-t", String(MOTION_SECONDS), "-i", from, "-map", "0:v:0", "-an", "-sn", "-dn", "-map_metadata", "-1",
      "-vf", `crop='min(iw,ih)':'min(iw,ih)',scale=${SIDE}:${SIDE}:flags=lanczos,fps=30,setsar=1,format=yuv420p`, "-c:v", "libx264", "-profile:v", "main", "-preset", "veryfast", "-crf", "25", "-maxrate", "1100k", "-bufsize", "2200k",
      "-g", "60", "-threads", "1", "-t", String(MOTION_SECONDS), "-movflags", "+faststart", "-f", "mp4", to], 60_000);
    if (!made) return null;
    if (!await ffmpeg(["-protocol_whitelist", "file", "-i", to, "-frames:v", "1", "-q:v", "4", "-f", "mjpeg", still], 10_000)) return null;
    const [clip, photo] = await Promise.all([readFile(to), readFile(still)]);
    return clip.length && clip.length <= MOST && photo.length ? { clip, still: photo } : null;
  } catch { return null; } finally { await rm(folder, { recursive: true, force: true }); }
}
