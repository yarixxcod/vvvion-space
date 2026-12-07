import { parseBenchDefinitions, parseBenchPage, type BenchSnapshot } from "./bench-data.ts";

export const BENCH_ORIGIN = "https://benchgecko.ai";
const PAGE_LIMIT = 200;
const MAX_PAGES = 12;
const FRESH_MS = 3 * 60 * 60 * 1_000;
const STALE_MS = 7 * 24 * 60 * 60 * 1_000;
const RETRY_MS = 10 * 60 * 1_000;
const MAX_BYTES = 1_200_000;
type Fetch = (url: string, init: RequestInit) => Promise<Response>;

async function readJson(fetcher: Fetch, path: string, signal: AbortSignal): Promise<unknown> {
  const response = await fetcher(BENCH_ORIGIN + path, { method: "GET", headers: { accept: "application/json" }, credentials: "omit", redirect: "error", signal });
  if (!response.ok || !/application\/(?:[a-z0-9+.-]+\+)?json(?:;|$)/i.test(response.headers.get("content-type") ?? "") || !response.body
      || Number(response.headers.get("content-length") ?? "0") > MAX_BYTES) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error("BenchGecko feed unavailable");
  }
  const reader = response.body.getReader();
  let size = 0;
  let payload = "";
  const decoder = new TextDecoder();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) throw new Error("BenchGecko feed exceeds budget");
      payload += decoder.decode(value, { stream: true });
    }
    return JSON.parse(payload + decoder.decode());
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

export async function readBenchSnapshot(fetcher: Fetch = fetch): Promise<BenchSnapshot> {
  // Fixed HTTPS read-only endpoints. No auth, request data, or user queries are forwarded.
  const signal = AbortSignal.timeout(14_000);
  const defs = readJson(fetcher, "/api/v1/benchmarks", AbortSignal.timeout(3_000))
    .then(parseBenchDefinitions).catch(() => parseBenchDefinitions(null));
  const pathFor = (page: number) => `/api/v1/models?limit=${PAGE_LIMIT}&page=${page}`;
  const first = await readJson(fetcher, pathFor(1), signal);
  const definitions = await defs;
  const head = parseBenchPage(first, definitions, 1);
  const pages = Math.min(head.pages, MAX_PAGES);
  let complete = pages === head.pages;
  const all = new Map(head.models.map(row => [row.benchSlug, row]));
  let asOf = head.asOf;
  for (let next = 2; next <= pages && !signal.aborted; next += 4) {
    const group = Array.from({ length: Math.min(4, pages - next + 1) }, (_, offset) => next + offset);
    const results = await Promise.allSettled(group.map(async page => parseBenchPage(await readJson(fetcher, pathFor(page), signal), definitions, page)));
    for (const result of results) {
      if (result.status !== "fulfilled" || result.value.pages !== head.pages || !result.value.models.length) {
        complete = false;
        continue;
      }
      const chunk = result.value;
      if (asOf && chunk.asOf && chunk.asOf < asOf) asOf = chunk.asOf;
      for (const row of chunk.models) if (!all.has(row.benchSlug)) all.set(row.benchSlug, row);
    }
  }
  complete &&= !signal.aborted;
  if (!all.size) throw new Error("BenchGecko catalog is empty");
  return { asOf, models: [...all.values()], complete };
}

export function createBenchCache(load: () => Promise<BenchSnapshot> = readBenchSnapshot, now = Date.now) {
  type Cached = { snapshot: BenchSnapshot; fetchedAt: number };
  let latest: Cached | undefined;
  let retryAt = 0;
  let pending: Promise<void> | undefined;

  const expired = () => !latest || now() - latest.fetchedAt >= STALE_MS;
  async function refresh() {
    if (pending) return pending;
    if (retryAt > now()) return;
    const loadTask = Promise.resolve().then(load).then(snapshot => {
      const stamp = now();
      // A timeout or missing page must not replace a recent full snapshot.
      if (snapshot.complete || !latest?.snapshot.complete || expired()) {
        latest = { snapshot, fetchedAt: stamp };
      }
      retryAt = stamp + (snapshot.complete ? FRESH_MS : RETRY_MS);
    }).catch(() => { retryAt = now() + RETRY_MS; }).finally(() => { pending = undefined; });
    pending = loadTask;
    return loadTask;
  }
  async function cachedBench() {
    const usable = !expired();
    if (usable) {
      if (!latest!.snapshot.complete || now() - latest!.fetchedAt >= FRESH_MS) void refresh();
    } else {
      await refresh();
    }
    const result = expired() ? undefined : latest;
    return {
      result,
      stale: !result || !result.snapshot.complete || now() - result.fetchedAt >= FRESH_MS,
    };
  }
  // This deliberately never initiates a request, nor accepts a partial/stale catalog.
  cachedBench.peekFresh = () => latest?.snapshot.complete && now() - latest.fetchedAt < FRESH_MS
    ? latest.snapshot : undefined;
  return cachedBench;
}
