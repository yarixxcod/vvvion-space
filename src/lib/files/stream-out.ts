/** Sends a file without stops: while one piece waits for its answer, the next one is already on the way. */
export type Tick = { ratio: number; loaded: number; total: number; /** No connection; it goes on by itself. */ idle?: boolean; /** Bytes a second. */ speed?: number };
export type Carry = (piece: Blob, offset: number, on: { wire: (loaded: number) => void; sent: () => void }, signal: AbortSignal) => Promise<void>;
/** A refusal of the server is final, everything else is repeated. */
export class Refused extends Error {}
export const PIECE = 8 * 1024 * 1024;
const PAUSES = [600, 1_500, 3_000, 6_000, 12_000, 20_000, 30_000, 30_000];
const canceled = () => new DOMException("Upload canceled", "AbortError");

function rest(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    let ready = false;
    const clean = () => { clearTimeout(timer); globalThis.removeEventListener?.("online", online); signal?.removeEventListener("abort", stop); };
    const finish = () => { clean(); resolve(); };
    const online = () => { if (ready) finish(); };
    const stop = () => { clean(); reject(canceled()); };
    const timer = setTimeout(() => { ready = true; if (globalThis.navigator?.onLine !== false) finish(); }, ms);
    globalThis.addEventListener?.("online", online);
    signal?.addEventListener("abort", stop, { once: true });
    if (signal?.aborted) stop();
  });
}

export async function streamOut(file: Blob, options: {
  carry: Carry; /** Bytes the server has, or null when it does not answer. */ have: () => Promise<number | null>;
  from?: number; piece?: number; ahead?: number; onProgress?: (tick: Tick) => void; signal?: AbortSignal;
}): Promise<void> {
  const { carry, have, piece = PIECE, ahead = 3, onProgress, signal } = options, size = file.size;
  let done = options.from ?? 0, fails = 0, shown = done;
  const marks: [number, number][] = [];
  const tell = (loaded: number, idle = false) => {
    const now = performance.now();
    if (idle) marks.length = 0; else { shown = Math.min(size, Math.max(loaded, shown)); marks.push([now, loaded]); while (marks.length > 2 && now - marks[0]![0] > 4_000) marks.shift(); }
    const [first, last] = [marks[0], marks.at(-1)];
    const speed = first && last && last[0] - first[0] > 400 ? Math.max(0, (last[1] - first[1]) / (last[0] - first[0]) * 1_000) : undefined;
    onProgress?.({ ratio: size ? shown / size : 1, loaded: shown, total: size, ...(idle ? { idle } : {}), ...(speed ? { speed } : {}) });
  };
  tell(done);
  while (done < size) {
    if (signal?.aborted) throw canceled();
    const round = new AbortController(), stop = () => round.abort();
    signal?.addEventListener("abort", stop, { once: true });
    const began = done, wires = new Map<number, number>();
    let next = done, problem: unknown = null;
    const going = new Set<Promise<void>>();
    try {
      while (next < size && !problem) {
        const at = next, body = file.slice(at, Math.min(size, at + piece));
        next += body.size;
        // Only one piece is on the wire at a time, so the connection is never shared and never idle.
        await new Promise<void>((sent) => {
          const work = carry(body, at, { wire: (loaded) => { wires.set(at, Math.min(body.size, loaded)); let sum = began; for (const n of wires.values()) sum += n; tell(sum); }, sent: () => sent() }, round.signal)
            .then(() => { wires.set(at, body.size); fails = 0; }, (error) => { problem ??= error; round.abort(); }).finally(() => { going.delete(work); sent(); });
          going.add(work);
        });
        while (going.size >= ahead && !problem) await Promise.race(going);
      }
      await Promise.all(going);
    } finally { signal?.removeEventListener("abort", stop); }
    if (!problem) { done = size; break; }
    if (signal?.aborted) throw canceled();
    if (problem instanceof Refused) throw problem;
    if (fails >= PAUSES.length) throw problem;
    tell(shown, true);
    await rest(PAUSES[fails]!, signal);
    fails += 1;
    const got = await have();
    if (got !== null) { if (got > done) fails = 0; done = Math.min(size, got); shown = done; }
  }
  tell(size);
}

const STALL_MS = 45_000;
/** Raw bytes by XMLHttpRequest: only it tells how much has left the device. */
export function xhrCarry(address: (offset: number, length: number) => { url: string; method?: string; headers: Record<string, string> }, refused: string): Carry {
  return (piece, offset, on, signal) => new Promise((resolve, reject) => {
    if (signal.aborted) { reject(canceled()); return; }
    const xhr = new XMLHttpRequest(), { url, method = "POST", headers } = address(offset, piece.size);
    xhr.open(method, url);
    xhr.withCredentials = true;
    xhr.setRequestHeader("content-type", "application/octet-stream");
    for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value);
    const stop = () => xhr.abort();
    signal.addEventListener("abort", stop, { once: true });
    let stalled: ReturnType<typeof setTimeout>;
    const alive = (ms = STALL_MS) => { clearTimeout(stalled); stalled = setTimeout(() => { reject(new Error("Сеть замерла")); xhr.abort(); }, ms); };
    alive();
    xhr.upload.onprogress = (event) => { alive(); on.wire(event.loaded); };
    xhr.upload.onload = () => { alive(130_000); on.wire(piece.size); on.sent(); };
    xhr.onerror = () => reject(new Error("Сеть пропала"));
    xhr.onabort = () => reject(canceled());
    xhr.onloadend = () => { clearTimeout(stalled); signal.removeEventListener("abort", stop); };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) { resolve(); return; }
      let message = refused;
      try { message = (JSON.parse(xhr.responseText) as { message?: string }).message || message; } catch { /* keep the fallback */ }
      const again = xhr.status >= 500 && xhr.status !== 507 || xhr.status === 408 || xhr.status === 409 || xhr.status === 429;
      reject(new (again ? Error : Refused)(message));
    };
    xhr.send(piece);
  });
}
