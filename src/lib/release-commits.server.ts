import { RELEASE_BRANCH, RELEASE_PAGE_SIZE, RELEASE_REPO, parseReleaseCommits, type ReleaseCommit, type ReleaseFeed } from "./release-commits.ts";

const ENDPOINT = `https://api.github.com/repos/${RELEASE_REPO}/commits?sha=${encodeURIComponent(RELEASE_BRANCH)}&per_page=${RELEASE_PAGE_SIZE}`;
const FRESH_MS = 15 * 60_000;
const STALE_MS = 7 * 24 * 60 * 60_000;
const RETRY_MS = 90_000;
const MAX_BYTES = 180_000;

async function readJson(response: Response) {
  if (!response.body || Number(response.headers.get("content-length") ?? "0") > MAX_BYTES) throw new Error("Bad feed size");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(text + decoder.decode()) as unknown;
      bytes += value.byteLength;
      if (bytes > MAX_BYTES) throw new Error("Feed exceeds limit");
      text += decoder.decode(value, { stream: true });
    }
  } finally { void reader.cancel().catch(() => undefined); }
}

export function createReleaseReader(fetcher: typeof fetch = fetch, now = Date.now) {
  let cache: { commits: ReleaseCommit[]; fetchedAt: number; etag: string | null } | undefined;
  let pending: Promise<void> | undefined;
  let retryAt = 0;
  function refresh() {
    if (pending || retryAt > now()) return pending;
    const headers: Record<string, string> = { accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "VVVion-Journal" };
    if (cache?.etag) headers["if-none-match"] = cache.etag;
    pending = (async () => {
      try {
        const res = await fetcher(ENDPOINT, { headers, credentials: "omit", redirect: "error", signal: AbortSignal.timeout(4_500) });
        if (res.status === 304 && cache) cache = { ...cache, fetchedAt: now() };
        else if (res.ok && /application\/(?:[\w.+-]+\+)?json/i.test(res.headers.get("content-type") ?? "")) {
          const commits = parseReleaseCommits(await readJson(res));
          if (!commits.length) throw new Error("Commit feed empty");
          cache = { commits, fetchedAt: now(), etag: res.headers.get("etag") };
        } else {
          void res.body?.cancel().catch(() => undefined);
          throw new Error("Commit feed unavailable");
        }
      } catch { retryAt = now() + RETRY_MS; }
    })().finally(() => { pending = undefined; });
    return pending;
  }
  return async (): Promise<ReleaseFeed> => {
    if (cache && now() - cache.fetchedAt < FRESH_MS) return { commits: cache.commits, status: "ok" };
    if (cache && now() - cache.fetchedAt < STALE_MS) {
      void refresh();
      return { commits: cache.commits, status: "stale" };
    }
    await refresh();
    return cache && now() - cache.fetchedAt < FRESH_MS
      ? { commits: cache.commits, status: "ok" }
      : { commits: [], status: "unavailable" };
  };
}

export const readReleaseCommits = createReleaseReader();
