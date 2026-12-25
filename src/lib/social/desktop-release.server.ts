import { signedMirrorOrigin } from "../mirror-identity.server.ts";
import type { Sql } from "@/lib/db";
import { cleanSignature, parseUpdatePath, semverNewer, updateWanted, updaterBody } from "@/lib/social/release-rules";
import { releasePrefix, streamObject, type BlobStore } from "@/lib/social/release-blob.server";
import { releaseReader, type StoredRelease } from "@/lib/social/release-stored.server";
import { githubRelease, sendRelease } from "@/lib/releases/github.server";
import type { ReleasePackage, SiteRelease } from "@/lib/releases/github";

type Row = StoredRelease & {
  version_name: string;
  file_name: string;
  changelog: string;
  signature: string;
  published_at: string | null;
};
type Current = { source: "github" | "live"; version: string; fileName: string; notes: string; signature: string; size: number; publishedAt: string | null; release: SiteRelease | null; row: Row | null };

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

function empty(): Response {
  return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
}

function originOf(request: Request): string {
  const mirror = signedMirrorOrigin();
  if (mirror) return mirror;
  const raw = request.headers.get("x-forwarded-host") || request.headers.get("host") || "";
  const host = raw.split(",")[0]?.trim() || "";
  const bare = host.split(":")[0]?.toLowerCase() || "";
  if (bare === "localhost" || bare === "127.0.0.1") return `http://${host}`;
  if (bare === "vvvion.space" || bare.endsWith(".vvvion.space")) return `https://${bare}`;
  return "https://vvvion.space";
}

/** The last file uploaded by hand before releases moved to GitHub. */
async function live(sql: Sql): Promise<Row | null> {
  const [row] = await sql<Row>`
    select r.slot, r.version_name, r.file_name, r.changelog, r.signature, r.size, r.next_idx, r.published_at, r.upload_id, r.chunk_bytes, r.fallback_from
    from desktop_release r join desktop_release_pref p on p.id = 1 and p.active_slot = r.slot where r.ready
  `;
  return row ? { ...row, slot: Number(row.slot), size: Number(row.size), next_idx: Number(row.next_idx) } : null;
}

export async function desktopCurrent(sql: Sql): Promise<Current | null> {
  const [{ release }, row] = await Promise.all([githubRelease("windows"), live(sql)]);
  if (release && (!row || !semverNewer(row.version_name, release.version))) {
    return { source: "github", version: release.version, fileName: release.fileName, notes: release.notes, signature: release.signature, size: release.size, publishedAt: release.publishedAt, release, row: null };
  }
  return row && { source: "live", version: row.version_name, fileName: row.file_name, notes: row.changelog, signature: row.signature, size: row.size, publishedAt: row.published_at, release: null, row };
}

async function linuxPackage(test: (file: ReleasePackage) => boolean): Promise<{ release: SiteRelease; file: ReleasePackage } | null> {
  const { release } = await githubRelease("linux");
  const file = release?.packages?.find(test);
  return release && file ? { release, file } : null;
}

/** `latest.deb` and `latest.rpm` lead to the newest package, its own name gives the file. */
export async function linuxBytes(request: Request, name: string): Promise<Response> {
  const latest = /^latest\.(deb|rpm)$/.exec(name)?.[1];
  const found = await linuxPackage((file) => (latest ? file.kind === latest : file.fileName === name));
  if (!found) return new Response("Не найдено", { status: 404, headers: { "cache-control": "no-store" } });
  if (latest) return Response.redirect(`${originOf(request)}/app/desktop/${found.file.fileName}`, 302);
  return sendRelease("linux", { ...found.release, ...found.file }, request);
}

export async function desktopUpdate(sql: Sql, request: Request): Promise<Response> {
  const path = parseUpdatePath(new URL(request.url).pathname);
  if (!path || !updateWanted(path)) return empty();
  if (path.target === "linux") {
    const kind = new URL(request.url).searchParams.get("bundle") === "rpm" ? "rpm" : "deb";
    const found = await linuxPackage((file) => file.kind === kind);
    if (!found || !semverNewer(found.release.version, path.version)) return empty();
    const { release, file } = found;
    return json(200, updaterBody({ version: release.version, notes: release.notes, publishedAt: release.publishedAt, url: `${originOf(request)}/app/desktop/${file.fileName}`, signature: file.signature }));
  }
  const row = await desktopCurrent(sql);
  if (!row || !semverNewer(row.version, path.version)) return empty();
  const origin = originOf(request);
  return json(200, updaterBody({
    version: row.version,
    notes: row.notes,
    publishedAt: row.publishedAt ? new Date(row.publishedAt).toISOString() : new Date().toISOString(),
    url: `${origin}/app/desktop/${row.fileName}`,
    signature: row.signature,
  }));
}

export async function desktopLatest(sql: Sql, request: Request): Promise<Response> {
  const row = await desktopCurrent(sql);
  if (!row) return new Response("Не найдено", { status: 404 });
  return Response.redirect(`${originOf(request)}/app/desktop/${row.fileName}`, 302);
}

export async function desktopSignature(sql: Sql, request: Request, name: string): Promise<Response> {
  const row = await desktopCurrent(sql);
  if (!row || (name !== "latest.sig" && name !== row.fileName + ".sig")) {
    return new Response("Не найдено", { status: 404, headers: { "cache-control": "no-store" } });
  }
  const signature = cleanSignature(row.signature);
  if (!signature) return new Response("Не найдено", { status: 404, headers: { "cache-control": "no-store" } });
  return new Response(request.method === "HEAD" ? null : signature + "\n", {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "content-disposition": `attachment; filename="${row.fileName}.sig"`,
      "cache-control": "no-store",
    },
  });
}

export async function desktopBytes(sql: Sql, store: BlobStore | null, request: Request, name: string): Promise<Response> {
  if (!/^[\w.-]+\.exe$/i.test(name) || name.includes("..")) return new Response("Не найдено", { status: 404 });
  const row = await desktopCurrent(sql);
  if (!row || row.fileName !== name) return new Response("Не найдено", { status: 404 });
  if (row.release) return sendRelease("windows", row.release, request);
  const stored = row.row!;
  if (!store && stored.fallback_from !== 0) return new Response("Не найдено", { status: 404 });
  return streamObject(releaseReader(sql, store, "windows", stored), releasePrefix("windows", stored.slot, stored.upload_id), stored.file_name, stored.size, request, "application/octet-stream", stored.chunk_bytes);
}
