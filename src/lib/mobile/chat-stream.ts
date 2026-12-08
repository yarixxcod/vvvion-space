export type MobileEvent =
  | { data: { delta: string } }
  | { data: { usage: { in: number; out: number } } }
  | { event: "error"; data: { code: string; message: string } };

const MAX_FRAME = 1_000_000;
const utf = new TextEncoder();
const boundedCount = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.min(Number.MAX_SAFE_INTEGER, Math.floor(value)) : 0;

export function decodeChatFrame(frame: string): MobileEvent | "done" | undefined {
  let type = "";
  const parts: string[] = [];
  for (const line of frame.split(/\r?\n/)) {
    if (line.startsWith("event:")) type = line.slice(6).trim();
    else if (line.startsWith("data:")) parts.push(line.slice(5).replace(/^ /, ""));
  }
  if (type === "done") return "done";
  if (type === "error") return { event: "error", data: { code: "busy", message: "Модель не смогла завершить ответ." } };
  if (type !== "delta" && type !== "usage") return;
  let json: { text?: unknown; usage?: { prompt_tokens?: unknown; completion_tokens?: unknown } };
  try { json = JSON.parse(parts.join("\n")); } catch { return; }
  if (type === "delta" && typeof json?.text === "string" && json.text) return { data: { delta: json.text } };
  if (type === "usage" && json?.usage) {
    return { data: { usage: { in: boundedCount(json.usage.prompt_tokens), out: boundedCount(json.usage.completion_tokens) } } };
  }
}

export async function adaptChatStream(
  stream: ReadableStream<Uint8Array>, publish: (event: MobileEvent) => void, signal: AbortSignal,
) {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  const abort = () => { void reader.cancel(signal.reason).catch(() => undefined); };
  signal.addEventListener("abort", abort, { once: true });
  let buffer = "";
  try {
    let ended = false;
    while (!ended) {
      signal.throwIfAborted();
      const chunk = await reader.read();
      ended = chunk.done;
      buffer += ended ? decoder.decode() : decoder.decode(chunk.value, { stream: true });
      // One badly formed upstream event must never keep growing the buffer.
      for (let found = /\r?\n\r?\n/.exec(buffer); found; found = /\r?\n\r?\n/.exec(buffer)) {
        if (found.index > MAX_FRAME) throw new Error("invalid_chat_stream");
        const event = decodeChatFrame(buffer.slice(0, found.index));
        buffer = buffer.slice(found.index + found[0].length);
        if (event === "done") return true;
        if (event) publish(event);
      }
      if (buffer.length > MAX_FRAME) throw new Error("invalid_chat_stream");
    }
    const last = buffer && decodeChatFrame(buffer);
    if (last === "done") return true;
    if (last) publish(last);
    signal.throwIfAborted();
    return false;
  } finally {
    signal.removeEventListener("abort", abort);
    // Stopping the adapter must not leave the upstream HTTP body retaining data.
    void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

export type StreamFrame = { number: number; body: Uint8Array };
type Done = { done: true; messageId: string; stopped?: true };
type EventFrame = MobileEvent | { data: Done };

export class MobileReplay {
  readonly frames: StreamFrame[] = [];
  number = 0;
  bytes = 0;
  finished = false;
  readonly references = new Set<() => void>();

  readonly id: string;
  readonly maxBytes: number;
  constructor(id: string, maxBytes = 512_000) {
    this.id = id;
    this.maxBytes = maxBytes;
  }

  write(event: EventFrame) {
    if (this.finished) return;
    if ("delta" in event.data && event.data.delta.length > 8_000) {
      // Cap retained frame bytes even if a provider returns a full response in one delta.
      // Avoid splitting a UTF-16 surrogate pair across independently parsed JSON frames.
      const text = event.data.delta;
      for (let from = 0; from < text.length;) {
        let end = Math.min(from + 8_000, text.length);
        if (end < text.length) {
          const last = text.charCodeAt(end - 1);
          if (last >= 0xd800 && last <= 0xdbff) end--;
        }
        this.write({ data: { delta: text.slice(from, end) } });
        from = end;
      }
      return;
    }
    this.number++;
    const eventType = "event" in event ? "event: " + event.event + "\n" : "";
    const body = utf.encode("id: " + this.id + "." + this.number + "\n" + eventType + "data: " + JSON.stringify(event.data) + "\n\n");
    this.bytes += body.byteLength;
    this.frames.push({ number: this.number, body });
    while (this.frames.length > 1 && (this.bytes > this.maxBytes || this.frames.length > 4096)) {
      this.bytes -= this.frames.shift()!.body.byteLength;
    }
    for (const wake of this.references) wake();
  }

  finish(messageId: string, stopped = false) {
    this.write({ data: { done: true, messageId, ...(stopped ? { stopped: true } : {}) } });
    this.finished = true;
    for (const wake of this.references) wake();
  }

  canReplay(after: number) {
    return Number.isSafeInteger(after) && after >= (this.frames[0]?.number ?? 1) - 1 && after <= this.number;
  }

  subscribe(after: number, signal: AbortSignal, heartbeatMs = 15_000) {
    let next = after + 1;
    let cancelled = false;
    let wake: (() => void) | undefined;
    return new ReadableStream<Uint8Array>({
      start(controller) { controller.enqueue(utf.encode("retry: 3000\n: connected\n\n")); },
      pull: async controller => {
        while (!cancelled && !signal.aborted) {
          if (!this.canReplay(next - 1)) {
            controller.enqueue(utf.encode('event: error\ndata: {"code":"not_found","message":"Окно восстановления потока истекло."}\n\n'));
            controller.close();
            return;
          }
          const frame = this.frames[next - (this.frames[0]?.number ?? 1)];
          if (frame) { next++; controller.enqueue(frame.body); return; }
          if (this.finished) { controller.close(); return; }
          const reason = await new Promise<"data" | "ping">(resolve => {
            const timer = setTimeout(() => { cleanup(); resolve("ping"); }, heartbeatMs);
            const cleanup = () => {
              clearTimeout(timer);
              this.references.delete(onChange);
              signal.removeEventListener("abort", onChange);
              wake = undefined;
            };
            const onChange = () => { cleanup(); resolve("data"); };
            wake = onChange;
            this.references.add(onChange);
            signal.addEventListener("abort", onChange, { once: true });
          });
          if (reason === "ping" && !cancelled && !signal.aborted) {
            controller.enqueue(utf.encode(": ping\n\n"));
            return;
          }
        }
        if (!cancelled) controller.close();
      },
      cancel() { cancelled = true; wake?.(); },
    });
  }
}
