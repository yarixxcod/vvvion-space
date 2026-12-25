import { signedMirrorOrigin } from "../mirror-identity.server.ts";
import { existsSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { auth } from "@/lib/auth/server";
import { getSql } from "@/lib/db";
import { assertAdmin } from "@/lib/social/access";
import { releasePrefix, releaseStore, streamObject, streamStoredApk } from "@/lib/social/release-blob.server";
import { desktopBytes, desktopCurrent, desktopLatest, desktopSignature, linuxBytes } from "@/lib/social/desktop-release.server";
import { versionDocument } from "@/lib/social/release-rules";
import { githubRelease, releaseToken, sendRelease } from "@/lib/releases/github.server";
import { RELEASE_REPOS, type SiteRelease } from "@/lib/releases/github";
import { releaseReader, type StoredRelease } from "@/lib/social/release-stored.server";

export { versionDocument };

const BUNDLED_CODE = 5;
const BUNDLED_NAME = "2.3.0";
const BUNDLED_FILE = "vvvion-space-2.3.0.apk";
const BUNDLED_NOTES =
  "• Убрана белая полоса сверху при открытии клавиатуры\n• Красивая загрузка при запуске в стиле сайта\n• Экран «Связи нет» с кнопкой «Повторить», если сайт не открылся\n• Обновлены встроенные файлы сайта — запуск быстрее";

export type ReleaseView = {
  source: "github" | "live" | "builtin";
  versionCode: number;
  versionName: string;
  fileName: string;
  changelog: string;
  force: boolean;
  size: number;
};

type LiveRow = StoredRelease & {
  version_code: number;
  version_name: string;
  file_name: string;
  changelog: string;
  force_update: boolean;
  ready: boolean;
  storage: string;
};

let bundledCache: Uint8Array | null | undefined;

function json(status: number, body: unknown, extra?: HeadersInit): Response {
  const headers = new Headers(extra);
  headers.set("content-type", "application/json; charset=utf-8");
  headers.set("cache-control", "no-store");
  return new Response(JSON.stringify(body), { status, headers });
}

function siteOrigin(request: Request): string {
  const mirror = signedMirrorOrigin();
  if (mirror) return mirror;
  const raw = request.headers.get("x-forwarded-host") || request.headers.get("host") || "";
  const host = raw.split(",")[0]?.trim() || "";
  const bare = host.split(":")[0]?.toLowerCase() || "";
  if (bare === "localhost" || bare === "127.0.0.1") return `http://${host}`;
  if (bare === "vvvion.space" || bare.endsWith(".vvvion.space")) return `https://${bare}`;
  return "https://vvvion.space";
}

async function bundledBytes(): Promise<Uint8Array | null> {
  if (bundledCache !== undefined) return bundledCache;
  const candidates = [
    fileURLToPath(new URL("./bundled-apk.bin", import.meta.url)),
    join(process.cwd(), "app-seed.apk"),
    join(process.cwd(), "src/lib/social/bundled-apk.bin"),
  ];
  for (const path of candidates) {
    try {
      const bytes = new Uint8Array(await readFile(path));
      if (bytes.byteLength > 1000 && bytes[0] === 0x50 && bytes[1] === 0x4b) {
        bundledCache = bytes;
        return bytes;
      }
    } catch {
      /* next place */
    }
  }
  bundledCache = null;
  return null;
}

async function pref(): Promise<{ hide: boolean; slot: number | null }> {
  const sql = await getSql();
  const rows = await sql<{ hide_builtin: boolean; active_slot: number | null }>`select hide_builtin, active_slot from app_release_pref where id = 1`;
  return { hide: Boolean(rows[0]?.hide_builtin), slot: rows[0]?.active_slot == null ? null : Number(rows[0].active_slot) };
}

/** The last file uploaded by hand before releases moved to GitHub. Used only while GitHub has nothing as new. */
async function liveRow(): Promise<LiveRow | null> {
  const flag = await pref();
  if (flag.slot !== 1 && flag.slot !== 2) return null;
  const rows = await (await getSql())<LiveRow>`
    select slot, version_code, version_name, file_name, changelog, force_update, size, next_idx, storage, upload_id, chunk_bytes, fallback_from
    from app_release where slot = ${flag.slot} and ready
  `;
  return rows[0] ?? null;
}

async function published(): Promise<{ release: SiteRelease | null; live: LiveRow | null }> {
  const [{ release }, live] = await Promise.all([githubRelease("android"), liveRow()]);
  return release && release.code >= (live?.version_code ?? 0) ? { release, live: null } : { release: null, live };
}

export async function releaseStatus(): Promise<ReleaseView | null> {
  const { release, live } = await published();
  if (release) return { source: "github", versionCode: release.code, versionName: release.version, fileName: release.fileName, changelog: release.notes, force: release.force, size: release.size };
  if (live) return { source: "live", versionCode: live.version_code, versionName: live.version_name, fileName: live.file_name, changelog: live.changelog, force: Boolean(live.force_update), size: live.size };
  const bundled = (await pref()).hide ? null : await bundledBytes();
  return bundled ? { source: "builtin", versionCode: BUNDLED_CODE, versionName: BUNDLED_NAME, fileName: BUNDLED_FILE, changelog: BUNDLED_NOTES, force: false, size: bundled.byteLength } : null;
}

export async function versionDocumentResponse(request: Request): Promise<Response> {
  const status = await releaseStatus();
  if (!status) {
    return json(200, { versionCode: 0, versionName: "0", apkUrl: "", changelog: "", force: false });
  }
  return json(200, versionDocument(siteOrigin(request), status));
}

function fileHeaders(name: string, size: number, range?: { start: number; end: number }): Headers {
  const headers = new Headers({
    "content-type": "application/vnd.android.package-archive",
    "x-content-type-options": "nosniff",
    "accept-ranges": "bytes",
    "cache-control": "public, max-age=86400",
    "content-disposition": `attachment; filename="${name.replace(/"/g, "")}"`,
  });
  if (range) {
    headers.set("content-range", `bytes ${range.start}-${range.end}/${size}`);
    headers.set("content-length", String(range.end - range.start + 1));
  } else {
    headers.set("content-length", String(size));
  }
  return headers;
}

function byteRange(header: string | null, size: number): { start: number; end: number } | "bad" | null {
  if (!header) return null;
  const match = /^bytes=(\d+)-(\d*)$/i.exec(header.trim());
  if (!match || size < 1) return "bad";
  const start = Number(match[1]);
  const end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= size || end < start) return "bad";
  return { start, end };
}

export async function apkFileResponse(request: Request, name: string): Promise<Response> {
  if (!/^[\w.-]+\.apk$/i.test(name) || name.includes("..")) return new Response("Не найдено", { status: 404 });
  const { release, live } = await published();
  if (release?.fileName === name) return sendRelease("android", release, request);
  if (live && live.file_name === name) return streamLive(request, live);
  const flag = await pref();
  if (!flag.hide && !live && !release && name === BUNDLED_FILE) {
    const bytes = await bundledBytes();
    if (bytes) return bytesResponse(request, BUNDLED_FILE, bytes);
  }
  return new Response("Не найдено", { status: 404 });
}

function bytesResponse(request: Request, name: string, bytes: Uint8Array): Response {
  const range = byteRange(request.headers.get("range"), bytes.byteLength);
  if (range === "bad") return new Response(null, { status: 416, headers: fileHeaders(name, bytes.byteLength) });
  const headers = fileHeaders(name, bytes.byteLength, range || undefined);
  if (request.method === "HEAD") return new Response(null, { status: range ? 206 : 200, headers });
  const slice = range ? bytes.subarray(range.start, range.end + 1) : bytes;
  const body = new Uint8Array(slice.byteLength);
  body.set(slice);
  return new Response(body.buffer as ArrayBuffer, { status: range ? 206 : 200, headers });
}

async function streamLive(request: Request, live: LiveRow): Promise<Response> {
  if (live.storage === "s3") {
    const store = releaseStore();
    if (!store && live.fallback_from !== 0) return new Response("Не найдено", { status: 404 });
    const reader = releaseReader(await getSql(), store, "android", live);
    return streamObject(reader, releasePrefix("android", live.slot, live.upload_id), live.file_name, live.size, request, "application/vnd.android.package-archive", live.chunk_bytes);
  }
  return streamStoredApk(await getSql(), request, live);
}

async function requireAdmin(request: Request): Promise<string | Response> {
  const session = await auth.api.getSession({ headers: request.headers });
  const id = session?.user?.id;
  if (!id) return json(401, { message: "Нужен аккаунт" });
  try {
    await assertAdmin(id);
  } catch (error) {
    return json(403, { message: error instanceof Error ? error.message : "Недостаточно прав" });
  }
  return id;
}

/** What the admin sees: where each app comes from and when it was last checked. */
export async function handleAppRelease(request: Request): Promise<Response> {
  const admin = await requireAdmin(request);
  if (admin instanceof Response) return admin;
  if (request.method !== "GET") return json(405, { message: "Приложения берутся из релизов GitHub, загружать их сюда не нужно" });
  // Opening the section is a check by itself, but not more than once a minute.
  const [android, windows, linux] = await Promise.all([githubRelease("android", 60_000), githubRelease("windows", 60_000), githubRelease("linux", 60_000)]);
  const [phone, desktop] = await Promise.all([releaseStatus(), desktopCurrent(await getSql())]);
  const card = (platform: "android" | "windows" | "linux", state: typeof android, current: { source: string; version: string; code?: number; size: number; notes: string } | null) => ({
    platform, repo: RELEASE_REPOS[platform], checkedAt: state.checkedAt, error: state.error, current,
    github: state.release && { version: state.release.version, tag: state.release.tag, publishedAt: state.release.publishedAt, page: state.release.page, sha256: state.release.sha256, force: state.release.force },
  });
  return json(200, { token: Boolean(releaseToken()), apps: [
    card("android", android, phone && { source: phone.source, version: phone.versionName, code: phone.versionCode, size: phone.size, notes: phone.changelog }),
    card("windows", windows, desktop && { source: desktop.source, version: desktop.version, size: desktop.size, notes: desktop.notes }),
    card("linux", linux, linux.release && { source: "github", version: linux.release.version, size: linux.release.size, notes: linux.release.notes }),
  ] });
}

export async function handlePublicApp(request: Request): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") return new Response("Нельзя", { status: 405 });
  try {
    const path = decodeURIComponent(new URL(request.url).pathname);
    if (path === "/app/version.json") return await versionDocumentResponse(request);
    if (path === "/app/assets.json") return appAssetsResponse(request);
    if (path === "/app/desktop/latest") return desktopLatest(await getSql(), request);
    if (path.startsWith("/app/desktop/") && path.endsWith(".sig")) {
      return desktopSignature(await getSql(), request, path.slice("/app/desktop/".length));
    }
    if (path.startsWith("/app/desktop/") && path.toLowerCase().endsWith(".exe")) {
      return desktopBytes(await getSql(), releaseStore(), request, path.slice("/app/desktop/".length));
    }
    if (path.startsWith("/app/desktop/") && /\.(deb|rpm)$/.test(path)) return await linuxBytes(request, path.slice("/app/desktop/".length));
    if (path.startsWith("/app/")) return await apkFileResponse(request, path.slice("/app/".length));
    return new Response("Не найдено", { status: 404 });
  } catch {
    return json(500, { message: "Обновление не открылось" });
  }
}

function appAssetsResponse(request: Request): Response {
  const file = [
    join(process.cwd(), "app-assets.json"),
    join(process.cwd(), ".output/public/app/assets.json"),
  ].find((item) => existsSync(item));
  if (!file) return new Response("Не найдено", { status: 404 });
  return new Response(request.method === "HEAD" ? null : readFileSync(file), {
    status: 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-cache",
    },
  });
}
