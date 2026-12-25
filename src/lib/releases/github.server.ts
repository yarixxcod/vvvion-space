import { byteRange, fileHeaders } from "@/lib/social/release-blob.server";
import { cleanSignature, releaseSizeOk } from "@/lib/social/release-rules";
import { checkRelease, neededFiles, pickRelease, RELEASE_REPOS, type GhRelease, type ReleasePlatform, type SiteRelease } from "@/lib/releases/github";

// The database starts on import; tests of the old uploads bring their own.
const getSql = async () => (await import("@/lib/db")).getSql();
const EVERY_MS = 10 * 60_000;
const API = "https://api.github.com/repos/";
type Row = { release: SiteRelease | null; etag: string | null; checked: number | null; error: string | null };
export type ReleaseState = { release: SiteRelease | null; checkedAt: number | null; error: string | null };

export const releaseToken = () => process.env.GITHUB_RELEASES_TOKEN?.trim() || "";

function ask(url: string, init: { accept: string; etag?: string | null }) {
  const headers = new Headers({ accept: init.accept, "user-agent": "vvvion.space", "x-github-api-version": "2022-11-28" });
  if (releaseToken()) headers.set("authorization", `Bearer ${releaseToken()}`);
  if (init.etag) headers.set("if-none-match", init.etag);
  return fetch(url, { headers, redirect: "manual", signal: AbortSignal.timeout(10_000) });
}

/** The file itself lives on GitHub's storage under a link that works for a few minutes. */
async function assetLink(platform: ReleasePlatform, assetId: number): Promise<string> {
  const response = await ask(`${API}${RELEASE_REPOS[platform]}/releases/assets/${assetId}`, { accept: "application/octet-stream" });
  await response.body?.cancel();
  const link = response.headers.get("location") ?? "";
  if (response.status < 300 || response.status > 399 || !URL.canParse(link)) throw new Error(reason(response.status));
  const url = new URL(link);
  if (url.protocol !== "https:" || !url.hostname.endsWith(".githubusercontent.com")) throw new Error("GitHub отдал незнакомый адрес файла");
  return link;
}

function reason(status: number): string {
  if (status === 401) return "GitHub не принял ключ: срок вышел или ключ удалён";
  if (status === 404) return releaseToken() ? "У ключа нет доступа к репозиторию" : "Репозиторий закрытый, нужен ключ GitHub";
  if (status === 403 || status === 429) return "GitHub временно ограничил запросы";
  return `GitHub ответил ${status}`;
}

async function assetText(platform: ReleasePlatform, assetId: number): Promise<string> {
  const response = await fetch(await assetLink(platform, assetId), { signal: AbortSignal.timeout(10_000) });
  if (!response.ok || Number(response.headers.get("content-length") ?? 0) > 20_000) { await response.body?.cancel(); throw new Error("Файл проверки не скачался"); }
  return (await response.text()).slice(0, 20_000);
}

async function readRow(platform: ReleasePlatform): Promise<Row> {
  const sql = await getSql();
  const [row] = await sql<{ release: SiteRelease | null; etag: string | null; checked: number | null; error: string | null }>`
    select release, etag, (extract(epoch from checked_at) * 1000)::float8 as checked, error from github_releases where platform = ${platform}`;
  return row ? { ...row, checked: row.checked === null ? null : Number(row.checked) } : { release: null, etag: null, checked: null, error: null };
}

async function refresh(platform: ReleasePlatform): Promise<void> {
  const sql = await getSql();
  // One of several requests does the check; the rest use what is known.
  const [mine] = await sql<{ etag: string | null }>`update github_releases set checked_at = now() where platform = ${platform}
    and (checked_at is null or checked_at < now() - interval '30 seconds') returning etag`;
  if (!mine) return;
  try {
    const response = await ask(`${API}${RELEASE_REPOS[platform]}/releases?per_page=20`, { accept: "application/vnd.github+json", etag: mine.etag });
    if (response.status === 304) return;
    if (!response.ok) { await response.body?.cancel(); throw new Error(reason(response.status)); }
    const picked = pickRelease(platform, (await response.json()) as GhRelease[]);
    if (!picked) throw new Error("В репозитории нет опубликованного релиза с установщиком");
    const { texts } = neededFiles(platform, picked);
    const read = Object.fromEntries(await Promise.all(Object.entries(texts).map(async ([key, asset]) => [key, await assetText(platform, asset.id)] as const)));
    const release = checkRelease(platform, picked, read);
    const files = release.packages ?? [release];
    if (files.some((file) => !releaseSizeOk(platform, file.size))) throw new Error("Размер установщика не подходит");
    if (platform !== "android" && files.some((file) => !cleanSignature(file.signature))) throw new Error("Подпись установщика не читается");
    await sql`update github_releases set release = ${JSON.stringify(release)}::jsonb, etag = ${response.headers.get("etag")}, error = null where platform = ${platform}`;
  } catch (error) {
    // The last good release keeps working. Without the tag the next check reads everything again.
    const message = error instanceof Error && /[а-я]/i.test(error.message) ? error.message : "GitHub не ответил";
    await sql`update github_releases set error = ${message}, etag = null where platform = ${platform}`;
  } finally {
    seen.delete(platform);
  }
}

const seen = new Map<ReleasePlatform, { until: number; row: Row }>();
const running = new Map<ReleasePlatform, Promise<void>>();

/** The release the site hands out. Phones and computers ask often enough to keep the check going without a schedule. */
export async function githubRelease(platform: ReleasePlatform, maxAge = EVERY_MS): Promise<ReleaseState> {
  if (process.env.VV_NO_OUTBOUND === "1") return { release: null, checkedAt: null, error: null };
  let row = seen.get(platform)?.row;
  if (!row || seen.get(platform)!.until < Date.now()) {
    row = await readRow(platform);
    seen.set(platform, { until: Date.now() + 20_000, row });
  }
  if ((row.checked ?? 0) < Date.now() - maxAge) {
    const job = running.get(platform) ?? refresh(platform).catch(() => undefined).finally(() => running.delete(platform));
    running.set(platform, job);
    // Nothing to show yet, or the admin wants it now: wait. Otherwise the answer is instant and the check goes on.
    if (!row.release || maxAge < EVERY_MS) { await job; row = await readRow(platform); }
  }
  return { release: row.release, checkedAt: row.checked, error: row.error };
}

const links = new Map<number, { until: number; link: string }>();

/** Passes the file from GitHub to the person, so a closed repository and the key stay out of sight. */
export async function sendRelease(platform: ReleasePlatform, release: SiteRelease, request: Request): Promise<Response> {
  const type = platform === "android" ? "application/vnd.android.package-archive" : "application/octet-stream";
  const range = byteRange(request.headers.get("range"), release.size);
  if (range === "bad") return new Response(null, { status: 416, headers: fileHeaders(release.fileName, release.size, type) });
  const headers = fileHeaders(release.fileName, release.size, type, range || undefined);
  const status = range ? 206 : 200;
  if (request.method === "HEAD") return new Response(null, { status, headers });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      let saved = links.get(release.assetId);
      if (!saved || saved.until < Date.now()) {
        saved = { until: Date.now() + 2 * 60_000, link: await assetLink(platform, release.assetId) };
        links.set(release.assetId, saved);
      }
      const upstream = await fetch(saved.link, { headers: range ? { range: `bytes=${range.start}-${range.end}` } : {}, signal: request.signal });
      const expected = range ? range.end - range.start + 1 : release.size;
      if (upstream.status === status && upstream.body && Number(upstream.headers.get("content-length")) === expected) return new Response(upstream.body, { status, headers });
      await upstream.body?.cancel();
    } catch (error) {
      if (request.signal.aborted) throw error;
    }
    links.delete(release.assetId);
  }
  return new Response("Файл сейчас не скачивается с GitHub. Попробуйте через минуту.", { status: 502, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
}
