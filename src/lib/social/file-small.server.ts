import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readCircleFile } from "./circle-files";

const DIR = join(tmpdir(), "vvvion-small");
const KEEP = 1_500;
/** A longer clip is not read whole for one frame. */
const MAX_SOURCE = 48_000_000;
const kept = (id: string) => join(DIR, `${id}.webp`);

// The server is small: one picture is made at a time, the others wait their turn.
let turn: Promise<unknown> = Promise.resolve();
const making = new Map<string, Promise<Buffer | null>>();
const inTurn = <T,>(work: () => Promise<T>): Promise<T> => {
  const mine = turn.then(work, work);
  turn = mine.catch(() => undefined);
  return mine;
};

function shrink(from: string, to: string): Promise<boolean> {
  return new Promise((resolve) => {
    const child = spawn("ffmpeg", ["-hide_banner", "-loglevel", "error", "-nostdin", "-y", "-protocol_whitelist", "file", "-threads", "1", "-i", from, "-map", "0:v:0", "-frames:v", "1", "-map_metadata", "-1",
      "-vf", "scale='min(640,iw)':'min(640,ih)':force_original_aspect_ratio=decrease", "-c:v", "libwebp", "-quality", "78", "-threads", "1", "-f", "webp", to], { stdio: "ignore", shell: false });
    const timer = setTimeout(() => child.kill("SIGKILL"), 12_000);
    child.on("error", () => { clearTimeout(timer); resolve(false); });
    child.on("close", (code) => { clearTimeout(timer); resolve(code === 0); });
  });
}

async function make(id: string, whole: () => Promise<Response>): Promise<Buffer | null> {
  const work = await mkdtemp(join(tmpdir(), "vvvion-pic-"));
  try {
    const response = await whole();
    if (response.status !== 200) return null;
    const source = join(work, "source");
    await writeFile(source, Buffer.from(await response.arrayBuffer()), { mode: 0o600 });
    const out = join(work, "small.webp");
    if (!(await shrink(source, out))) return null;
    const small = await readFile(out);
    await mkdir(DIR, { recursive: true, mode: 0o700 });
    await rename(out, kept(id));
    const all = await readdir(DIR);
    if (all.length > KEEP) {
      const aged = await Promise.all(all.map(async (name) => ({ name, at: (await stat(join(DIR, name)).catch(() => null))?.mtimeMs ?? 0 })));
      for (const old of aged.sort((a, b) => a.at - b.at).slice(0, 300)) await rm(join(DIR, old.name), { force: true });
    }
    return small;
  } catch { return null; } finally { await rm(work, { recursive: true, force: true }); }
}

/** A small picture of a photo or the first frame of a video. The right to see it is checked on every request, exactly as for the file itself. */
export const readCircleSmall = (request: Request, id: string) => smallOf(request, id, (asked) => readCircleFile(asked, id));

/** The same for a file of the Disk or the Megadisk. "read" checks the owner and gives the whole file. */
export async function smallOf(request: Request, id: string, read: (request: Request) => Promise<Response>): Promise<Response> {
  const headers = new Headers(request.headers);
  headers.delete("range");
  const url = new URL(request.url);
  url.searchParams.delete("small");
  // The bytes are needed here, not an address of another server.
  url.searchParams.set("proxy", "1");
  const ask = (method: string) => read(new Request(url, { method, headers }));
  const seen = await ask("HEAD");
  if (seen.status !== 200) return seen;
  const type = seen.headers.get("content-type") ?? "";
  const size = Number(seen.headers.get("content-length") ?? 0);
  const none = () => new Response(null, { status: 404, headers: { "cache-control": "no-store" } });
  if (!/^(image|video)\//.test(type) || type.startsWith("image/svg") || size > MAX_SOURCE) return none();
  let small: Uint8Array | null = await readFile(kept(id)).catch(() => null);
  if (!small) {
    const running = making.get(id) ?? inTurn(() => make(id, () => ask("GET"))).finally(() => making.delete(id));
    making.set(id, running);
    small = await running;
  }
  if (!small) return none();
  return new Response(request.method === "HEAD" ? null : new Uint8Array(small), {
    headers: { "content-type": "image/webp", "content-length": String(small.length), "cache-control": "private, max-age=604800", "x-content-type-options": "nosniff", vary: "cookie, authorization" },
  });
}
