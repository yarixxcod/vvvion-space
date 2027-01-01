/** A file that arrives without stops: the sender does not wait for an answer before the next piece. Every piece is cut
 *  into parts; several parts travel on to the storage at once, and each of them is completed only after the one before it. */
export type Sink = {
  /** Bytes of the file the storage already has. */
  had: number; size: number; part: number; lanes: number;
  /** Carries one part. Its storing must be finished only after `turn`, and not at all when `turn` is rejected. */
  put: (offset: number, bytes: Uint8Array, turn: Promise<void>) => Promise<void>;
  /** After a piece: what the database should remember. */
  kept?: (have: number) => Promise<void>;
};
/** The sender asks how much has arrived and goes on from there. */
export class StreamBreak extends Error {}
const WAIT_MS = 25_000;
const IDLE_MS = 60_000;
/** The storage takes at most eight connections from one address, and reading needs some of them. */
const LANES = 5;
let free = LANES;
const queue: (() => void)[] = [];
async function lane(): Promise<void> { if (free > 0) { free -= 1; return; } await new Promise<void>((go) => queue.push(go)); }
function leave() { const next = queue.shift(); if (next) next(); else free += 1; }

class Pipe {
  cursor: number; have: number; dead: Error | null = null; private own = 0; private last: Promise<void> = Promise.resolve();
  private waiting = new Set<() => void>(); idle?: ReturnType<typeof setTimeout>; busy = 0;
  readonly sink: Sink;
  constructor(sink: Sink) { this.sink = sink; this.cursor = this.have = sink.had; }
  private wake() { for (const one of [...this.waiting]) one(); }
  async until(ready: () => boolean, ms: number): Promise<void> {
    if (this.dead) throw this.dead;
    if (ready()) return;
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => done(new StreamBreak("Кусок не на месте")), ms);
      const done = (error?: Error) => { clearTimeout(timer); this.waiting.delete(look); if (error) reject(error); else resolve(); };
      const look = () => { if (this.dead) done(this.dead); else if (ready()) done(); };
      this.waiting.add(look);
    });
  }
  fail(error: unknown) { this.dead ??= error instanceof Error ? error : new StreamBreak("Загрузка прервалась"); this.wake(); }
  /** Takes bytes that begin at `start`. A repeated piece may meet the remains of its first sending: what is on its way already is cut off. */
  async push(start: number, whole: Uint8Array): Promise<void> {
    await this.until(() => this.own < this.sink.lanes + 2, 120_000);
    if (start > this.cursor) throw new StreamBreak("Кусок не на месте");
    const bytes = whole.subarray(this.cursor - start);
    if (!bytes.byteLength) return;
    const offset = this.cursor, before = this.last;
    this.cursor += bytes.byteLength; this.own += 1;
    this.last = (async () => {
      await lane();
      try { if (this.dead) throw this.dead; await this.sink.put(offset, bytes, before); this.have = offset + bytes.byteLength; }
      finally { leave(); this.own -= 1; }
    })();
    this.last.then(() => this.wake(), (error) => this.fail(error));
    this.wake();
  }
}
const pipes = new Map<string, Promise<Pipe>>();
const rest = (id: string, pipe: Pipe) => {
  clearTimeout(pipe.idle);
  if (pipe.dead) { pipes.delete(id); return; }
  pipe.idle = setTimeout(() => { if (!pipe.busy) pipes.delete(id); }, IDLE_MS); pipe.idle.unref?.();
};

/** Bytes that are safely stored, while a file is on its way through this process. */
export async function streamedSoFar(id: string): Promise<number | null> { const pipe = await pipes.get(id)?.catch(() => null); return pipe && !pipe.dead ? pipe.have : null; }
export const forgetStream = (id: string) => { const made = pipes.get(id); pipes.delete(id); void made?.then((pipe) => pipe.fail(new StreamBreak("Загрузка прервана")), () => undefined); };

/** One piece of the file `id`. `open` is asked only for the first piece. Returns how much of the file is stored. */
export async function streamIn(id: string, offset: number, body: ReadableStream<Uint8Array>, length: number, open: () => Promise<Sink>): Promise<number> {
  let made = pipes.get(id);
  if (!made) { made = open().then((sink) => new Pipe(sink)); pipes.set(id, made); made.catch(() => { if (pipes.get(id) === made) pipes.delete(id); }); }
  const pipe = await made;
  const end = offset + length, { size, part } = pipe.sink;
  if (end > size) throw new Error("Кусок не на месте");
  pipe.busy += 1;
  const reader = body.getReader();
  let held: Uint8Array[] = [], holds = 0, at = offset; // `at`: the place in the file right after the held bytes
  const flush = async () => { if (!holds) return; const bytes = held.length === 1 ? held[0]! : new Uint8Array(Buffer.concat(held, holds)); const start = at - holds; held = []; holds = 0; await pipe.push(start, bytes); };
  try {
    await pipe.until(() => pipe.cursor >= offset, WAIT_MS);
    let came = 0;
    try {
      for (;;) {
        const step = await reader.read();
        if (step.done) break;
        let bytes = step.value; came += bytes.byteLength;
        if (came > length) throw new Error("Кусок файла не принят");
        // A repeated piece: what is already on its way is skipped.
        if (!holds && at < pipe.cursor) { const extra = Math.min(bytes.byteLength, pipe.cursor - at); at += extra; bytes = bytes.subarray(extra); }
        while (bytes.byteLength) { const take = Math.min(part - holds, bytes.byteLength); held.push(bytes.subarray(0, take)); holds += take; at += take; bytes = bytes.subarray(take); if (holds === part) await flush(); }
      }
    } catch (error) { if (!pipe.dead) await flush(); throw error; } // what has come before the break is not sent again
    await flush();
    if (came !== length) throw new StreamBreak("Кусок файла пришёл не целиком");
    await pipe.until(() => pipe.have >= end, 120_000);
    await pipe.sink.kept?.(pipe.have);
    return pipe.have;
  } finally {
    // The rest of a refused piece is read to nowhere: a torn connection would lose the answer.
    void (async () => { while (!(await reader.read()).done); })().catch(() => undefined);
    pipe.busy -= 1; rest(id, pipe);
    if (pipe.dead && pipes.get(id) === made) pipes.delete(id);
  }
}
