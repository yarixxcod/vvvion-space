import { UPLOAD_MAX_BYTES } from "../files/upload-limit.ts";

export const RELEASE_CHUNK = 512 * 1024;
export const ANDROID_MIN = 1000;
export const WINDOWS_MIN = 1024 * 1024;
const RELEASE_SIZE_LIMITS = { android: ANDROID_MIN, windows: WINDOWS_MIN, linux: WINDOWS_MIN } as const;

export function releaseSizeOk(platform: keyof typeof RELEASE_SIZE_LIMITS, size: number): boolean {
  return Number.isSafeInteger(size) && size >= RELEASE_SIZE_LIMITS[platform] && size <= UPLOAD_MAX_BYTES;
}

const SEMVER = /^\d+\.\d+\.\d+$/;

export function semverOk(value: string): boolean {
  return SEMVER.test(value);
}

export function compareSemver(left: string, right: string): number {
  const a = left.split(".").map(Number);
  const b = right.split(".").map(Number);
  for (let i = 0; i < 3; i += 1) {
    const diff = (a[i] || 0) - (b[i] || 0);
    if (diff) return diff > 0 ? 1 : -1;
  }
  return 0;
}

export function semverNewer(next: string, current: string): boolean {
  return semverOk(next) && (!current || (semverOk(current) && compareSemver(next, current) > 0));
}

export function exeName(version: string): string {
  return `vvvion-space-desktop-${version}-x64-setup.exe`;
}

export type LinuxPackage = "deb" | "rpm";

export function linuxName(version: string, kind: LinuxPackage): string {
  return `vvvion-space-desktop-${version}-${kind === "deb" ? "amd64" : "x86_64"}.${kind}`;
}

export function chunkCount(size: number, chunkBytes = RELEASE_CHUNK): number {
  if (size < 1) return 0;
  return Math.ceil(size / chunkBytes);
}

export function chunkSpan(size: number, index: number, chunkBytes = RELEASE_CHUNK): { start: number; bytes: number } {
  const start = index * chunkBytes;
  return { start, bytes: Math.max(0, Math.min(chunkBytes, size - start)) };
}

/** Accept a Tauri `.sig`: base64 whose decoded text starts with `untrusted comment:`. */
export function cleanSignature(value: unknown): string | null {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text || text.length > 4096) return null;
  if (!/^[A-Za-z0-9+/=\s]+$/.test(text)) return null;
  const compact = text.replace(/\s/g, "");
  if (compact.length < 8 || compact.length % 4 === 1) return null;
  const decoded = Buffer.from(compact, "base64").toString("utf8");
  if (!decoded.startsWith("untrusted comment:")) return null;
  return text;
}

export type UpdatePath = { target: string; arch: string; version: string } | null;

export function parseUpdatePath(pathname: string): UpdatePath {
  const match = /^\/api\/app\/desktop\/update\/([^/]+)\/([^/]+)\/([^/]+)\/?$/.exec(pathname);
  if (!match) return null;
  return { target: decodeURIComponent(match[1] || ""), arch: decodeURIComponent(match[2] || ""), version: decodeURIComponent(match[3] || "") };
}

export function updateWanted(path: UpdatePath): boolean {
  return Boolean(path && (path.target === "windows" || path.target === "linux") && path.arch === "x86_64" && semverOk(path.version));
}

export function updaterBody(input: { version: string; notes: string; publishedAt: string; url: string; signature: string }) {
  const published = new Date(input.publishedAt);
  const pub = Number.isNaN(published.getTime()) ? new Date().toISOString() : published.toISOString();
  return {
    version: input.version,
    notes: input.notes,
    pub_date: pub.replace(/\.\d{3}Z$/, "Z"),
    url: input.url,
    signature: input.signature.trim(),
  };
}

/** Public Android manifest. Field names and order are part of the app contract. */
export function versionDocument(origin: string, view: { versionCode: number; versionName: string; fileName: string; changelog: string; force: boolean }) {
  return {
    versionCode: view.versionCode,
    versionName: view.versionName,
    apkUrl: `${origin}/app/${view.fileName}`,
    changelog: view.changelog,
    force: view.force,
  };
}
