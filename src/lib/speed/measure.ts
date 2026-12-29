export type SpeedResult = {
  download: number | null;
  upload: number | null;
  ping: number | null;
  jitter: number | null;
  /** The delay while the line is full: games and calls feel this one. */
  loaded: number | null;
  /** What the test itself spent, in bytes. */
  spent: number;
  edge: SpeedEdge | null;
};
export type SpeedEdge = { place: string; provider: string; address: string };
export type SpeedPhase = "ping" | "download" | "upload";
export type SpeedMode = "light" | "full";
type Plan = { streams: number; seconds: number; piece: number; down: number; up: number };
export const SPEED_PLANS: Record<SpeedMode, Plan> = {
  light: { streams: 2, seconds: 5, piece: 2_000_000, down: 15_000_000, up: 8_000_000 },
  full: { streams: 6, seconds: 9, piece: 25_000_000, down: 250_000_000, up: 120_000_000 },
};
const ORIGIN = "https://speed.cloudflare.com";
const SAID = "Сервер измерения сейчас не отвечает. Попробуйте ещё раз.";

export function median(values: number[]): number {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return 0;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}
export function mbps(bytes: number, milliseconds: number): number {
  return bytes > 0 && milliseconds > 0 ? (bytes * 8) / milliseconds / 1000 : 0;
}
export const wobble = (pings: number[]): number | null => pings.length < 2 ? null
  : pings.slice(1).reduce((sum, value, at) => sum + Math.abs(value - pings[at]!), 0) / (pings.length - 1);

type Mark = { at: number; bytes: number };
/** The latest mark that is not younger than this moment. */
function lastOf(marks: Mark[], until: number): Mark {
  for (let i = marks.length - 1; i >= 0; i--) if (marks[i]!.at <= until) return marks[i]!;
  return { at: 0, bytes: 0 };
}
/** The pace of a line: the marks are "so many bytes by this moment". The first part, while the line warms up, is left out. */
export function pace(marks: { at: number; bytes: number }[]): number {
  const last = marks.at(-1);
  if (!last || last.at <= 0) return 0;
  const from = lastOf(marks, Math.min(1_500, last.at * 0.3));
  return last.at - from.at < 150 ? mbps(last.bytes, last.at) : mbps(last.bytes - from.bytes, last.at - from.at);
}

export type SpeedUse = "hd" | "uhd" | "calls" | "games" | "work";
/** What the line is good for: 2 yes, 1 with breaks, 0 no. */
export function goodFor(result: Pick<SpeedResult, "download" | "upload" | "ping" | "jitter" | "loaded">): Record<SpeedUse, 0 | 1 | 2> {
  const down = result.download ?? 0, up = result.upload ?? 0, delay = Math.max(result.ping ?? 999, (result.loaded ?? result.ping ?? 999) * 0.6), shake = result.jitter ?? 0;
  const grade = (yes: boolean, almost: boolean): 0 | 1 | 2 => (yes ? 2 : almost ? 1 : 0);
  return {
    hd: grade(down >= 8, down >= 4),
    uhd: grade(down >= 30, down >= 18),
    calls: grade(down >= 4 && up >= 3 && delay <= 150 && shake <= 40, down >= 1.5 && up >= 1 && delay <= 300),
    games: grade(delay <= 60 && shake <= 15 && down >= 5, delay <= 120 && down >= 2),
    work: grade(down >= 50 && up >= 10, down >= 20 && up >= 4),
  };
}

function edgeOf(headers: Headers): SpeedEdge | null {
  const word = (name: string) => (headers.get(name) ?? "").trim().slice(0, 80);
  const edge = { place: [word("cf-meta-colo"), word("cf-meta-city")].filter(Boolean).join(", "), provider: word("cf-meta-asn") ? `AS${word("cf-meta-asn")}` : "", address: word("cf-meta-ip") };
  return edge.place || edge.provider || edge.address ? edge : null;
}

export async function measureSpeed(
  signal: AbortSignal,
  onProgress: (phase: SpeedPhase, result: SpeedResult, live: number | null) => void,
  mode: SpeedMode = "light",
): Promise<SpeedResult> {
  const result: SpeedResult = { download: null, upload: null, ping: null, jitter: null, loaded: null, spent: 0, edge: null };
  const plan = SPEED_PLANS[mode];
  const address = (path: string) => `${ORIGIN}${path}${path.includes("?") ? "&" : "?"}nonce=${crypto.randomUUID()}`;
  const once = async (stop: AbortSignal) => {
    const start = performance.now();
    const response = await fetch(address("/__down?bytes=0"), { cache: "no-store", credentials: "omit", signal: AbortSignal.any([stop, AbortSignal.timeout(8_000)]) });
    if (!response.ok) throw new Error(SAID);
    result.edge ??= edgeOf(response.headers);
    await response.arrayBuffer();
    return performance.now() - start;
  };
  signal.throwIfAborted();
  const pings: number[] = [];
  for (let i = 0; i < 11; i++) {
    const took = await once(signal);
    if (i === 0) continue; // The first one also opens the connection.
    pings.push(took);
    result.ping = median(pings);
    result.jitter = wobble(pings);
    onProgress("ping", { ...result }, null);
  }
  for (const phase of ["download", "upload"] as const) {
    signal.throwIfAborted();
    const most = phase === "download" ? plan.down : plan.up;
    const over = new AbortController(), stop = AbortSignal.any([signal, over.signal]);
    const start = performance.now(), marks: { at: number; bytes: number }[] = [], loaded: number[] = [];
    let bytes = 0, asked = 0, failed: unknown = null;
    const took = (more: number) => {
      bytes += more;
      const at = performance.now() - start;
      if (at >= plan.seconds * 1_000 || bytes >= most) over.abort();
    };
    const line = async () => {
      while (!stop.aborted && asked < most) {
        const piece = Math.min(plan.piece, most - asked);
        asked += piece;
        if (phase === "download") {
          const response = await fetch(address(`/__down?bytes=${piece}`), { cache: "no-store", credentials: "omit", signal: stop });
          if (!response.ok || !response.body) throw new Error(SAID);
          const reader = response.body.getReader();
          for (;;) { const { done, value } = await reader.read(); if (done) break; took(value.byteLength); }
        } else await send(address("/__up"), noise(Math.min(piece, 4_000_000)), stop, took);
      }
    };
    const clock = setInterval(() => {
      const at = performance.now() - start, before = lastOf(marks, at - 700);
      marks.push({ at, bytes });
      result[phase] = pace(marks);
      onProgress(phase, { ...result }, mbps(bytes - before.bytes, at - before.at));
    }, 200);
    const beat = (async () => { while (!stop.aborted) { await new Promise((next) => setTimeout(next, 450)); if (!stop.aborted) loaded.push(await once(stop)); } })().catch(() => undefined);
    const guard = setTimeout(() => over.abort(), plan.seconds * 1_000 + 500);
    await Promise.all(Array.from({ length: plan.streams }, () => line().catch((error: unknown) => { if (!stop.aborted) { failed ??= error; } })));
    clearInterval(clock);
    clearTimeout(guard);
    marks.push({ at: performance.now() - start, bytes });
    over.abort();
    void beat;
    signal.throwIfAborted();
    // One of the lines may be refused; the test fails only when nothing at all went through.
    if (!bytes) throw failed instanceof Error ? failed : new Error(SAID);
    result.spent += bytes;
    result[phase] = pace(marks);
    if (loaded.length) result.loaded = Math.max(result.loaded ?? 0, median(loaded));
    onProgress(phase, { ...result }, null);
  }
  return result;
}

function noise(size: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(size);
  for (let i = 0; i < size; i += 65_536) crypto.getRandomValues(bytes.subarray(i, Math.min(i + 65_536, size)));
  return bytes;
}
/** Only XMLHttpRequest tells how much has already left. */
function send(url: string, body: Uint8Array<ArrayBuffer>, stop: AbortSignal, took: (bytes: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    let sent = 0;
    const off = () => request.abort();
    stop.addEventListener("abort", off, { once: true });
    const end = (work: () => void) => { stop.removeEventListener("abort", off); work(); };
    request.open("POST", url);
    request.setRequestHeader("content-type", "text/plain");
    request.upload.onprogress = (event) => { const more = event.loaded - sent; sent = event.loaded; if (more > 0) took(more); };
    request.onload = () => end(() => (request.status < 300 ? resolve() : reject(new Error(SAID))));
    request.onerror = () => end(() => reject(new Error(SAID)));
    request.onabort = () => end(resolve);
    if (stop.aborted) { resolve(); return; }
    request.send(body);
  });
}
