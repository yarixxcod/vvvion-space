import { cleanSearchSummary, type SearchSummary } from "../ai/search-types.ts";
import { chatMusic, type ListSong } from "../music/list-core.ts";
import { bigPicture } from "../music/online-core.ts";

export type MobileEvent =
  | { data: { delta: string } }
  | { data: { usage: { in: number; out: number } } }
  | { event: "step"; data: { id: string; tool: string; label: string; status: "running" | "done" | "error"; detail?: string } }
  | { event: "sources"; data: { sources: Array<{ title: string; url: string; snippet: string }>; search?: SearchSummary } }
  | { event: "image"; data: { url: string } }
  | { event: "reason"; data: { text: string } }
  | { event: "task"; data: { id: string } }
  | { event: "meta"; data: { truncated: true } }
  /** The reply is being spoken: its recording comes as a file. */
  | { event: "voicing"; data: Record<string, never> }
  /** Music the assistant has put on. */
  | { event: "music"; data: { name: string; wave: boolean; songs: ListSong[] } }
  | { event: "file"; data: { id: string; name: string; mime: string; size: number; url: string } }
  | { event: "error"; data: { code: string; message: string } };

const MAX_FRAME = 1_000_000;
const utf = new TextEncoder();
const boundedCount = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.min(Number.MAX_SAFE_INTEGER, Math.floor(value)) : 0;

function publicUrl(value: unknown, forImage = false) {
  if (typeof value !== "string" || value.length > 2000) return undefined;
  if (forImage && /^\/api\/disk\/[A-Za-z0-9_-]{8,80}$/.test(value)) return value;
  try {
    const url = new URL(value);
    if ((url.protocol !== "https:" && (forImage || url.protocol !== "http:")) || url.username || url.password) return undefined;
    return url.href;
  } catch {
    return undefined;
  }
}

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

/** `trace`: the caller asked to see how the model thought, as the site shows it. */
export function decodeChatFrame(frame: string, trace = false): MobileEvent | "done" | undefined {
  let type = "";
  const parts: string[] = [];
  for (const line of frame.split(/\r?\n/)) {
    if (line.startsWith("event:")) type = line.slice(6).trim();
    else if (line.startsWith("data:")) parts.push(line.slice(5).replace(/^ /, ""));
  }
  if (type === "done") return "done";
  if (type === "error") {
    // Only words of the site itself: whatever a provider said in its own language stays on the server.
    let told: unknown;
    try { told = object(JSON.parse(parts.join("\n"))).message; } catch { /* the usual words */ }
    const message = typeof told === "string" && /^[А-ЯЁ][^{}<>]*$/.test(told) ? told.replace(/\s+/g, " ").trim().slice(0, 300) : "";
    return { event: "error", data: { code: "busy", message: message || "Модель не смогла завершить ответ." } };
  }
  if (!["delta", "usage", "step", "sources", "image", "reason", "task", "meta", "file", "voicing", "music"].includes(type)) return;
  if (type === "voicing") return trace ? { event: "voicing", data: {} } : undefined;
  let json: Record<string, unknown>;
  try { json = object(JSON.parse(parts.join("\n"))); } catch { return; }
  if (type === "delta" && typeof json.text === "string" && json.text) return { data: { delta: json.text } };
  if (type === "usage" && json.usage) {
    const usage = object(json.usage);
    return { data: { usage: { in: boundedCount(usage.prompt_tokens), out: boundedCount(usage.completion_tokens) } } };
  }
  if (type === "music") { const music = chatMusic(json); return music ? { event: "music", data: { ...music, songs: music.songs.map((song) => (song.art ? { ...song, art: bigPicture(song.art) } : song)) } } : undefined; }
  if (type === "reason") return trace && typeof json.text === "string" && json.text ? { event: "reason", data: { text: json.text.slice(0, 8_000) } } : undefined;
  if (type === "meta") return trace && json.truncated === true ? { event: "meta", data: { truncated: true } } : undefined;
  if (type === "file") {
    const file = object(json.file);
    return trace && typeof file.id === "string" && typeof file.name === "string" && typeof file.url === "string" && /^\/api\/[\w./?=&-]{4,300}$/.test(file.url)
      ? { event: "file", data: { id: file.id.slice(0, 120), name: file.name.slice(0, 180), mime: typeof file.mime === "string" ? file.mime.slice(0, 120) : "", size: boundedCount(file.size), url: file.url } } : undefined;
  }
  if (type === "task" && typeof json.id === "string" && /^[a-f0-9-]{36}$/.test(json.id)) return { event: "task", data: { id: json.id } };
  if (type === "image") {
    const url = publicUrl(json.url, true);
    if (url) return { event: "image", data: { url } };
  }
  if (type === "step") {
    const { id, tool, label, status, detail } = json;
    if (typeof id === "string" && typeof tool === "string" && typeof label === "string" &&
        (status === "running" || status === "done" || status === "error")) {
      return { event: "step", data: { id: id.slice(0, 120), tool: tool.slice(0, 80), label: label.slice(0, 160), status,
        ...(typeof detail === "string" ? { detail: detail.slice(0, 160) } : {}) } };
    }
  }
  if (type === "sources" && Array.isArray(json.sources)) {
    const sources = json.sources.slice(0, 8).flatMap(value => {
      const row = object(value);
      const url = publicUrl(row.url);
      return url && typeof row.title === "string"
        ? [{ url, title: row.title.slice(0, 240), snippet: typeof row.snippet === "string" ? row.snippet.slice(0, 600) : "" }] : [];
    });
    return { event: "sources", data: { sources, search: cleanSearchSummary(json.search) } };
  }
}

export async function adaptChatStream(
  stream: ReadableStream<Uint8Array>, publish: (event: MobileEvent) => void, signal: AbortSignal, trace = false,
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
        const event = decodeChatFrame(buffer.slice(0, found.index), trace);
        buffer = buffer.slice(found.index + found[0].length);
        if (event === "done") return true;
        if (event) publish(event);
      }
      if (buffer.length > MAX_FRAME) throw new Error("invalid_chat_stream");
    }
    const last = buffer && decodeChatFrame(buffer, trace);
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
