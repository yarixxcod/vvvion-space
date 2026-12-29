import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, chownSync, createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statfsSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { getSql } from "@/lib/db";
import { byteRange } from "@/lib/http/byte-range";
import { publicFetch } from "@/lib/security/net-guard";
import { lockSecret } from "@/lib/seal/secrets";
import { assertActive } from "@/lib/social/access";
import { normalizeGrabUrl } from "./grab-options";
import { longLink, pageFiles, type PageFile } from "./grab-page.server";
import { grabProviderConfig, resolveYoutubeWithProvider } from "./grab-provider.server";
import { authorOf, coverOf, GRAB_LIMIT, kindOf, optionsOf, PROGRESS, readProgress, safeName, takeArgs, titleOf, typeOf, whyFailed, type GrabFile, type GrabLook, type GrabTask, type ToolInfo } from "./grab-tool";
import { cookieFile } from "./grab-cookies";
import { CLIP_NAMES, clipHost, rewriteInstagram, type ClipHost } from "./grab-url";

/**
 * Downloading by a link. The work is done by yt-dlp in a process of its own: without the settings and passwords of the site around it,
 * as a user without rights, and only for the social networks from the list. Files lie on the disk of the server for a short time.
 */
const KEEP_MS = 20 * 60_000, LOOK_MS = 15 * 60_000, TAKE_MS = 25 * 60_000, AT_ONCE = 2, IN_LINE = 12, ITEMS = 10, FREE_AFTER = 1_500 * 1024 * 1024;
const BUNDLED = () => process.env.VVVION_YTDLP || "/opt/vvvion/yt-dlp";
const root = () => join(tmpdir(), "vvvion-grab");
const fresh = () => join(root(), "tool", "yt-dlp");
const AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

type Look = { user: string; cookies: string; site: ClipHost; made: number; shown: GrabLook; dir: string; cover: string; info: boolean; page: PageFile[] };
type Task = { user: string; made: number; shown: GrabTask; dir: string; paths: string[]; stop: AbortController };
const looks = new Map<string, Look>(), tasks = new Map<string, Task>(), recent = new Map<string, number[]>();
let running = 0, checkedAt = 0, swept = false;
const line: (() => void)[] = [];
export class GrabError extends Error { status: number; constructor(message: string, status = 400) { super(message); this.status = status; } }
const id = () => randomBytes(18).toString("base64url");

const drop = (dir: string) => { try { rmSync(dir, { recursive: true, force: true }); } catch { /* the system cleans the folder of temporary files */ } };
function sweep() {
  mkdirSync(root(), { recursive: true });
  if (!swept) {
    swept = true;
    // What an earlier run of the server left behind.
    for (const name of readdirSync(root())) if (name !== "tool" && name !== "cache") drop(join(root(), name));
  }
  const now = Date.now();
  for (const [key, one] of looks) if (now - one.made > LOOK_MS) { looks.delete(key); drop(one.dir); }
  for (const [key, one] of tasks) if (one.shown.until && now > one.shown.until) { tasks.delete(key); drop(one.dir); }
}
let timer: ReturnType<typeof setInterval> | null = null;
function folder(): string {
  sweep();
  timer ??= setInterval(sweep, 60_000);
  timer.unref?.();
  const dir = join(root(), id());
  mkdirSync(dir, { mode: 0o755 });
  if (process.getuid?.() === 0) chownSync(dir, 65534, 65534);
  return dir;
}

async function turn<T>(work: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  if (running >= AT_ONCE) {
    if (line.length >= IN_LINE) throw new GrabError("Сейчас много загрузок. Попробуйте через минуту", 429);
    await new Promise<void>((go, no) => {
      const next = () => { signal?.removeEventListener("abort", leave); go(); };
      const leave = () => { const at = line.indexOf(next); if (at >= 0) line.splice(at, 1); no(signal?.reason); };
      line.push(next);
      signal?.addEventListener("abort", leave, { once: true });
    });
  } else running += 1;
  try { return await work(); } finally { const next = line.shift(); if (next) next(); else running -= 1; }
}

/** The sign-in to a network, when the administrator has given one. It lies on the disk only while the downloader runs. */
async function signIn(user: string, site: ClipHost): Promise<string> {
  const sql = await getSql();
  const [row] = await sql<{ cookies: string; for_all: boolean }>`select cookies, for_all from grab_access where site = ${site}`;
  if (!row || row.cookies.startsWith("vvk1.")) return "";
  return row.for_all || (await assertActive(user)).role === "admin" ? row.cookies : "";
}
async function asOwner<T>(site: ClipHost, cookies: string, dir: string, run: (args: string[]) => Promise<T>): Promise<T> {
  if (!cookies) return run([]);
  const path = join(dir, "cookies.txt");
  writeFileSync(path, cookies, { mode: 0o600 });
  if (process.getuid?.() === 0) chownSync(path, 65534, 65534);
  try { return await run(["--cookies", path]); } finally {
    try {
      // The networks change the cookies as they go: an old copy would sign the account out.
      const next = cookieFile(readFileSync(path, "utf8"), site);
      if (next && next !== cookies) await (await getSql())`update grab_access set cookies = ${lockSecret(next)} where site = ${site}`;
    } catch { /* the kept ones stay */ }
    rmSync(path, { force: true });
  }
}
const NEEDS_NAME = /log ?in|sign in|cookies|authenticat|registered users|empty media response|ip address is blocked|rate.?limit|http error 4(?:01|03|29)/i;
/** Pages where photos stand next to videos: there "no video" means nothing yet. */
const PHOTOS = new Set<ClipHost>(["instagram", "tiktok", "x", "bluesky", "telegram", "pinterest", "vk", "threads"]);

type Ran = { code: number | null; out: string; err: string };
/** One run of the downloader. */
function tool(args: string[], dir: string, limits: { ms: number; signal?: AbortSignal; onLine?: (text: string) => void; watch?: () => string | null }): Promise<Ran> {
  const script = existsSync(fresh()) ? fresh() : BUNDLED();
  if (!existsSync(script)) return Promise.resolve({ code: 127, out: "", err: "the downloader is not in this image" });
  const store = join(root(), "cache");
  if (!existsSync(store)) { mkdirSync(store, { recursive: true }); if (process.getuid?.() === 0) chownSync(store, 65534, 65534); }
  const own = ["--ignore-config", "--no-plugin-dirs", "--cache-dir", store, "--no-warnings", "--color", "never", "--socket-timeout", "20", "--retries", "3", "--fragment-retries", "5", "--extractor-retries", "2",
    "--use-extractors", "all,-generic", "--js-runtimes", `node:${process.execPath}`,
    ...(/^(?:https?|socks5h?):\/\//.test(process.env.VVVION_GRAB_PROXY ?? "") ? ["--proxy", process.env.VVVION_GRAB_PROXY!] : [])];
  return new Promise((done, fail) => {
    const child = spawn(process.env.VVVION_PYTHON || "python3", ["-I", script, ...own, ...args], {
      cwd: dir, detached: true, stdio: ["ignore", "pipe", "pipe"], ...(process.getuid?.() === 0 ? { uid: 65534, gid: 65534 } : {}),
      // Nothing of the site: neither the database nor the keys.
      env: { PATH: process.env.PATH ?? "/usr/local/bin:/usr/bin:/bin", HOME: dir, TMPDIR: dir, LANG: "C.UTF-8", PYTHONUNBUFFERED: "1", PYTHONDONTWRITEBYTECODE: "1" },
    });
    let out = "", err = "", rest = "", ended = false, why = "";
    const kill = () => { try { process.kill(-child.pid!, "SIGKILL"); } catch { child.kill("SIGKILL"); } };
    const stop = () => { why = "stopped"; kill(); };
    const late = setTimeout(() => { why = "too long"; kill(); }, limits.ms);
    const look = limits.watch && setInterval(() => { const bad = limits.watch!(); if (bad) { why = bad; kill(); } }, 1_500);
    limits.signal?.addEventListener("abort", stop, { once: true });
    if (limits.signal?.aborted) stop();
    child.stdout.setEncoding("utf8").on("data", (text: string) => {
      if (!limits.onLine) { out += text; if (out.length > 24_000_000) { why = "too much"; kill(); } return; }
      const lines = (rest + text).split(/\r?\n/);
      rest = lines.pop()!.slice(-10_000);
      lines.forEach(limits.onLine);
    });
    child.stderr.setEncoding("utf8").on("data", (text: string) => { err = (err + text).slice(-8_000); });
    const close = (code: number | null, error?: Error) => {
      if (ended) return;
      ended = true;
      clearTimeout(late); clearInterval(look);
      limits.signal?.removeEventListener("abort", stop);
      if (error) fail(error);
      else if (why === "stopped") fail(new GrabError("Остановлено"));
      else if (why === "too long") fail(new GrabError("Загрузка шла слишком долго и остановлена. Выберите качество ниже"));
      else if (why) fail(new GrabError(why));
      else done({ code, out, err });
    };
    child.on("error", (error) => { console.error("[grab] the downloader did not start:", error.message); close(null, new GrabError("Загрузчик на сервере не запустился", 503)); });
    child.on("close", (code) => close(code));
  });
}

const version = (path: string) => new Promise<string>((done) => {
  const child = spawn(process.env.VVVION_PYTHON || "python3", ["-I", path, "--version"], { env: { PATH: process.env.PATH ?? "", HOME: tmpdir() }, stdio: ["ignore", "pipe", "ignore"], timeout: 30_000 });
  let out = "";
  child.stdout.on("data", (text) => { out += String(text); });
  child.on("error", () => done("")); child.on("close", (code) => done(code === 0 ? out.trim() : ""));
});
/** The networks change their pages often, and so does the downloader: once a day the server takes its newest release and compares its sum. */
export async function refreshTool(force = false): Promise<string> {
  if (process.env.VVVION_GRAB_UPDATE === "0" || !force && Date.now() - checkedAt < 24 * 3_600_000) return "";
  checkedAt = Date.now();
  const get = async (name: string, most: number) => {
    const res = await publicFetch(`https://github.com/yt-dlp/yt-dlp/releases/latest/download/${name}`, { headers: { "user-agent": "vvvion" }, signal: AbortSignal.timeout(90_000) }, { allowHosts: ["github.com", "githubusercontent.com"], hops: 5 });
    if (!res.ok || Number(res.headers.get("content-length") ?? 0) > most) { await res.body?.cancel().catch(() => undefined); throw new Error(`${name}: ${res.status}`); }
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length > most) throw new Error(`${name} is too big`);
    return bytes;
  };
  try {
    const sum = /^([0-9a-f]{64})\s+\*?yt-dlp$/m.exec((await get("SHA2-256SUMS", 100_000)).toString("utf8"))?.[1];
    const now = existsSync(fresh()) ? fresh() : BUNDLED(), hash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
    if (!sum || existsSync(now) && hash(readFileSync(now)) === sum) return "";
    const bytes = await get("yt-dlp", 20 * 1024 * 1024);
    if (hash(bytes) !== sum) throw new Error("the sum does not match");
    mkdirSync(join(root(), "tool"), { recursive: true, mode: 0o755 });
    const next = `${fresh()}.${id()}`;
    writeFileSync(next, bytes, { mode: 0o644 });
    chmodSync(next, 0o644);
    const [mine, theirs] = await Promise.all([version(now), version(next)]);
    if (!theirs || mine && theirs <= mine) { rmSync(next, { force: true }); return ""; }
    renameSync(next, fresh());
    console.info(`[grab] the downloader is now ${theirs}, it was ${mine || "absent"}`);
    return theirs;
  } catch (error) { console.error("[grab] no new version of the downloader:", error instanceof Error ? error.message : error); return ""; }
}

function mayAsk(user: string) {
  const now = Date.now(), own = (recent.get(user) ?? []).filter((at) => now - at < 3_600_000);
  if (own.length >= 60) throw new GrabError("Слишком много загрузок за час. Попробуйте позже", 429);
  if (recent.size > 5_000) recent.clear();
  recent.set(user, [...own, now]);
}

export async function lookAt(user: string, raw: unknown): Promise<GrabLook> {
  await assertActive(user);
  let url: string;
  try { url = normalizeGrabUrl(raw); } catch (error) { throw new GrabError(error instanceof Error ? error.message : "Нужна ссылка"); }
  mayAsk(user);
  void refreshTool();
  url = await longLink(url).catch(() => url);
  const site = clipHost(url)!;
  if (site === "instagram") url = rewriteInstagram(url);
  const siteName = CLIP_NAMES[site], dir = folder(), key = id();
  try {
    // An address that begins with "https://" cannot be taken for an option; "--" says it once more.
    const read = (more: string[]) => tool([...more, "-J", "--no-playlist", "--playlist-items", `1:${ITEMS}`, "--ignore-errors", "--", url], dir, { ms: 70_000 });
    const parse = (text: string) => { try { return JSON.parse(text) as ToolInfo | null; } catch { return null; } };
    let cookies = "", ran = await turn(() => read([])), info = parse(ran.out);
    if (!info && NEEDS_NAME.test(ran.err) && (cookies = await signIn(user, site))) {
      ran = await turn(() => asOwner(site, cookies, dir, read));
      info = parse(ran.out);
    }
    if (info?.is_live || info?.live_status === "is_live") throw new GrabError("Это прямой эфир. Его можно сохранить, когда он закончится");
    const options = info ? optionsOf(info) : [];
    let page: PageFile[] = [];
    if (!options.some((one) => one.kind === "video")) {
      // Photos, albums and posts that the downloader does not know.
      if (PHOTOS.has(site) || !whyFailed(ran.err, siteName)) page = await pageFiles(url).catch(() => []);
      if (!page.length && site === "youtube" && grabProviderConfig()) page = [await resolveYoutubeWithProvider(url, "video")];
      if (page.length) options.unshift({ id: "page", kind: page.every((one) => /\.mp4|\/video/i.test(one.url)) ? "video" : "photo", label: page.length > 1 ? `Все файлы, ${page.length}` : "Файл из записи", hint: "как в оригинале", bytes: 0 });
    }
    if (!options.length) {
      console.error("[grab]", site, ran.code, ran.err.replace(/https?:\/\/\S+/g, "…").replace(/\s+/g, " ").slice(-400));
      if (ran.code === 127) throw new GrabError("Загрузчик на сервере не установлен", 503);
      throw new GrabError(whyFailed(ran.err, siteName) ?? "По этой ссылке нет ни видео, ни звука, ни фото", 422);
    }
    if (info) writeFileSync(join(dir, "info.json"), ran.out, { mode: 0o644 });
    const cover = (info && coverOf(info)) || page.find((one) => /\.(?:jpe?g|png|webp)/i.test(one.url))?.url || "";
    const shown: GrabLook = { look: key, site, siteName, url, title: info ? titleOf(info) : page[0]!.title, author: info ? authorOf(info) : "", seconds: Math.round(info?.duration ?? 0), cover: cover ? `/api/grab?cover=${key}` : "", count: Math.max(page.length, info?.entries?.filter(Boolean).length ?? 1, 1), options };
    looks.set(key, { user, cookies, site, made: Date.now(), shown, dir, cover, info: Boolean(info), page });
    return shown;
  } catch (error) { drop(dir); throw error; }
}

const weigh = (dir: string) => { let sum = 0; for (const name of readdirSync(dir)) { try { sum += statSync(join(dir, name)).size; } catch { /* just renamed */ } } return sum; };
function free(): number { try { const disk = statfsSync(root()); return disk.bavail * disk.bsize; } catch { return Infinity; } }

export async function take(user: string, lookId: unknown, option: unknown): Promise<GrabTask> {
  await assertActive(user);
  const look = looks.get(String(lookId ?? "")), choice = look?.shown.options.find((one) => one.id === option);
  if (!look || look.user !== user || !choice) throw new GrabError("Ссылка устарела. Вставьте её ещё раз", 410);
  if ([...tasks.values()].filter((one) => one.user === user && !one.shown.until).length >= 2) throw new GrabError("Сначала дождитесь двух прошлых загрузок", 429);
  if (choice.bytes > GRAB_LIMIT) throw new GrabError("Файл больше 700 МБ. Выберите качество ниже", 413);
  if (free() < FREE_AFTER + Math.max(choice.bytes * 2, 200 * 1024 * 1024)) throw new GrabError("На сервере сейчас мало места. Попробуйте позже", 507);
  mayAsk(user);
  look.made = Date.now();
  const shown: GrabTask = { task: id(), state: "wait", pct: 0, loaded: 0, total: choice.bytes, speed: 0, title: look.shown.title, error: "", files: [], until: 0 };
  const task: Task = { user, made: Date.now(), shown, dir: folder(), paths: [], stop: new AbortController() };
  tasks.set(shown.task, task);
  void turn(() => work(task, look, choice.id), task.stop.signal).catch((error: unknown) => {
    shown.state = "error";
    shown.error = error instanceof GrabError ? error.message : "Файл не скачался. Попробуйте ещё раз";
    if (!(error instanceof GrabError)) console.error("[grab] take", error instanceof Error ? error.message : error);
    shown.until = Date.now() + 5 * 60_000;
    drop(task.dir);
  });
  return shown;
}

async function work(task: Task, look: Look, option: string) {
  const { shown, dir } = task;
  shown.state = "load";
  if (option === "page") {
    for (const [at, one] of look.page.entries()) {
      task.stop.signal.throwIfAborted();
      await pageFile(one, join(dir, String(at + 1).padStart(3, "0")), task).catch((error: unknown) => { if (task.stop.signal.aborted || look.page.length === 1) throw error; });
      shown.pct = Math.round((at + 1) * 100 / look.page.length);
    }
  } else {
    const parts = new Map<string, number>();
    const heavy = () => weigh(dir) > GRAB_LIMIT * 1.6 ? "Файл больше 700 МБ. Выберите качество ниже" : free() < FREE_AFTER / 2 ? "На сервере кончается место. Попробуйте позже" : null;
    const run = (from: string[]) => asOwner(look.site, look.cookies, dir, (more) => tool([...more, ...takeArgs(option), "--no-playlist", "--playlist-items", `1:${ITEMS}`, "--ignore-errors", "--no-mtime", "--newline", "--progress", "--progress-delta", "0.7", "--progress-template", `download:${PROGRESS}`,
      "--concurrent-fragments", "3", "-o", "%(playlist_index|1)03d.%(ext)s", ...from], dir, {
      ms: TAKE_MS, signal: task.stop.signal, watch: heavy,
      onLine: (text) => {
        const now = readProgress(text);
        if (!now) { if (/^\[(?:Merger|ExtractAudio|VideoRemuxer|Fixup\w*)\]/.test(text)) shown.state = "join"; return; }
        parts.set(`${now.index}/${now.part}`, now.loaded);
        shown.state = "load";
        shown.loaded = [...parts.values()].reduce((sum, one) => sum + one, 0);
        shown.speed = now.speed;
        // Picture and sound come one after another: the whole is what the page promised, or this part when it promised nothing.
        shown.total = Math.max(shown.total, now.count > 1 ? 0 : now.total, shown.loaded);
        const share = shown.total ? shown.loaded / shown.total : 0;
        shown.pct = Math.max(shown.pct, Math.min(97, Math.round(100 * (now.count > 1 ? (now.index - 1 + (now.total ? now.loaded / now.total : 0)) / now.count : share))));
      },
    }));
    let ran = await run(["--load-info-json", join(look.dir, "info.json")]);
    if (!found(dir).length) { shown.loaded = 0; parts.clear(); ran = await run(["--", look.shown.url]); }
    if (!found(dir).length) {
      console.error("[grab]", look.shown.site, ran.code, ran.err.replace(/https?:\/\/\S+/g, "…").replace(/\s+/g, " ").slice(-400));
      throw new GrabError(whyFailed(ran.err, look.shown.siteName) ?? "Файл не скачался. Попробуйте другое качество");
    }
  }
  const files = found(dir);
  if (!files.length) throw new GrabError("Файл не скачался. Попробуйте ещё раз");
  task.paths = files.map((name) => join(dir, name));
  shown.files = files.map((name, at): GrabFile => {
    const ext = name.split(".").at(-1)!, mime = typeOf(ext)!;
    return { name: safeName(files.length > 1 ? `${shown.title.slice(0, 74)} ${at + 1}` : shown.title, ext), bytes: statSync(join(dir, name)).size, mime, kind: kindOf(mime), url: `/api/grab?file=${shown.task}&n=${at}` };
  });
  shown.loaded = shown.total = shown.files.reduce((sum, one) => sum + one.bytes, 0);
  Object.assign(shown, { pct: 100, speed: 0, state: "done", until: Date.now() + KEEP_MS });
}
/** Finished files only: parts have a longer name, like "001.f137.mp4". */
const found = (dir: string) => readdirSync(dir).filter((name) => /^\d{1,3}\.[a-z0-9]{2,4}$/i.test(name) && typeOf(name.split(".")[1]!) && statSync(join(dir, name)).size > 300).sort();

const EXT: [RegExp, string][] = [[/png/, "png"], [/webp/, "webp"], [/gif/, "gif"], [/^image\/jpe?g/, "jpg"], [/webm/, "webm"], [/^video\//, "mp4"], [/mpeg|mp3/, "mp3"], [/^audio\//, "m4a"]];
async function pageFile(one: PageFile, path: string, task: Task) {
  const res = await publicFetch(one.url, { headers: { "user-agent": AGENT, referer: one.referer, accept: "*/*" }, signal: task.stop.signal }, { hops: 4 });
  const mime = (res.headers.get("content-type") ?? "").toLowerCase(), octet = /octet-stream/.test(mime);
  const ext = octet ? /\.(jpe?g|png|webp|gif|webm)(?:$|\?)/i.exec(one.url)?.[1]?.replace("jpeg", "jpg") ?? "mp4" : EXT.find(([kind]) => kind.test(mime))?.[1];
  if (!res.ok || !res.body || !ext) { await res.body?.cancel().catch(() => undefined); throw new GrabError("Сеть не отдала файл. Попробуйте ещё раз"); }
  let sum = 0;
  await pipeline(Readable.fromWeb(res.body as never), async function* (chunks: AsyncIterable<Buffer>) {
    for await (const chunk of chunks) {
      sum += chunk.length;
      task.shown.loaded += chunk.length;
      if (sum > GRAB_LIMIT) throw new GrabError("Файл больше 700 МБ");
      yield chunk;
    }
  }, createWriteStream(`${path}.${ext}`));
}

export function taskOf(user: string, key: string | null): GrabTask {
  const task = tasks.get(key ?? "");
  if (!task || task.user !== user) throw new GrabError("Файл уже удалён с сервера. Вставьте ссылку ещё раз", 410);
  return task.shown;
}
export function stopTask(user: string, key: unknown): { ok: true } {
  const task = tasks.get(String(key ?? ""));
  if (task?.user === user) { task.stop.abort(new GrabError("Остановлено")); if (task.shown.state === "done") { tasks.delete(task.shown.task); drop(task.dir); } }
  return { ok: true };
}
export async function grabAct(user: string, body: Record<string, unknown>) {
  if (body.action === "look") return lookAt(user, body.url);
  if (body.action === "take") return take(user, body.look, body.option);
  if (body.action === "stop") return stopTask(user, body.task);
  throw new GrabError("Нужно действие");
}

/** The file itself. The long random name in the address is the pass: a player and the downloads of a phone send no account. */
export function fileAnswer(request: Request, params: URLSearchParams): Response {
  const task = tasks.get(params.get("file") ?? ""), at = Number(params.get("n") ?? 0), path = task?.paths[at], file = task?.shown.files[at];
  if (!path || !file || !existsSync(path)) return new Response("Файл уже удалён с сервера. Скачайте его ещё раз.", { status: 410, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
  // Someone is still watching or saving: the file stays a little longer, but not for hours.
  task!.shown.until = Math.min(Math.max(task!.shown.until, Date.now() + 5 * 60_000), task!.made + 90 * 60_000);
  const size = statSync(path).size, span = byteRange(request.headers.get("range"), size);
  const headers = new Headers({ "content-type": file.mime, "accept-ranges": "bytes", "cache-control": "private, no-store", "x-content-type-options": "nosniff", "x-robots-tag": "noindex", "referrer-policy": "no-referrer",
    "content-disposition": `${params.get("view") === "1" ? "inline" : "attachment"}; filename="file.${path.split(".").at(-1)}"; filename*=UTF-8''${encodeURIComponent(file.name).replace(/['()*]/g, (sign) => `%${sign.charCodeAt(0).toString(16).toUpperCase()}`)}` });
  if (span === "bad") { headers.set("content-range", `bytes */${size}`); return new Response(null, { status: 416, headers }); }
  const { start, end } = span ?? { start: 0, end: size - 1 };
  headers.set("content-length", String(end - start + 1));
  if (span) headers.set("content-range", `bytes ${start}-${end}/${size}`);
  return new Response(request.method === "HEAD" ? null : Readable.toWeb(createReadStream(path, { start, end })) as ReadableStream, { status: span ? 206 : 200, headers });
}
export async function coverAnswer(params: URLSearchParams): Promise<Response> {
  const look = looks.get(params.get("cover") ?? ""), none = () => new Response(null, { status: 404, headers: { "cache-control": "no-store" } });
  if (!look?.cover) return none();
  const res = await publicFetch(look.cover, { headers: { "user-agent": AGENT, referer: look.shown.url, accept: "image/*" }, signal: AbortSignal.timeout(15_000) }, { hops: 3 }).catch(() => null);
  const mime = res?.headers.get("content-type")?.split(";")[0] ?? "";
  if (!res?.ok || !/^image\/(?:jpeg|png|webp|gif|avif)$/.test(mime) || Number(res.headers.get("content-length") ?? 0) > 8_000_000) { await res?.body?.cancel().catch(() => undefined); return none(); }
  const chunks: Uint8Array[] = [];
  let sum = 0;
  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) { sum += chunk.length; if (sum > 8_000_000) return none(); chunks.push(chunk); }
  return new Response(Buffer.concat(chunks), { headers: { "content-type": mime, "cache-control": "private, max-age=900", "x-content-type-options": "nosniff" } });
}
