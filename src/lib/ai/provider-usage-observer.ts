import type { Usage } from "./types";
import { parseProviderUsage } from "./provider-usage";

const sseFrameCap = 256 * 1024;
const jsonCap = 2 * 1024 * 1024;

/** Observe only provider usage counters while the real consumer reads. Unlike
 * cloning a Response, this keeps exactly one stream reader/backpressure path. */
export function observeProviderUsage(
  response: Response,
  observed: (usage: Usage) => void,
): Response {
  const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
  if (!response.ok || !response.body || response.status === 204 || response.status === 205) return response;
  const isSse = /text\/(event-stream|plain)/.test(contentType);
  const isJson = contentType.includes("json") || !contentType;
  if (!isSse && !isJson) return response;
  let pending = "";
  let discard = false;
  let byteCount = 0;
  let usage: Usage | undefined;
  let event = "";
  let discardEvent = false;
  let skipLf = false;
  let reported = false;
  const decoder = new TextDecoder();

  function publish() {
    if (reported || !usage) return;
    reported = true;
    try { observed(usage); } catch { /* analytics must not interrupt the answer */ }
  }

  function readUsage(payload: string) {
    if (!payload || reported) return;
    if (payload === "[DONE]") {
      // Some consumers correctly stop reading at the sentinel rather than EOF.
      publish();
      return;
    }
    try {
      const parsed = JSON.parse(payload);
      const next = parseProviderUsage(parsed?.usage);
      if (next) usage = { ...usage, ...next };
    } catch { /* malformed provider data has no telemetry value */ }
  }

  function sseLine() {
    if (discard) discardEvent = true;
    else if (!pending) {
      if (!discardEvent) readUsage(event.trim());
      event = "";
      discardEvent = false;
    } else if (!discardEvent && pending.startsWith("data:")) {
      const line = pending.slice(5).replace(/^ /, "");
      if (event.length + line.length + 1 > sseFrameCap) {
        discardEvent = true;
        event = "";
      } else {
        event += (event ? "\n" : "") + line;
      }
    }
    pending = "";
    discard = false;
  }

  function sseChunk(text: string) {
    let start = 0;
    for (const match of text.matchAll(/[\r\n]/g)) {
      if (skipLf && match.index === start && match[0] === "\n") {
        start += 1;
        skipLf = false;
        continue;
      }
      const length = match.index - start;
      if (!discard && pending.length + length <= sseFrameCap) {
        pending += text.slice(start, match.index);
      } else {
        pending = "";
        discard = true;
      }
      sseLine();
      skipLf = match[0] === "\r";
      start = match.index + 1;
    }
    if (start === text.length) return;
    skipLf = false;
    if (!discard && pending.length + text.length - start <= sseFrameCap) {
      pending += text.slice(start);
    } else {
      pending = "";
      discard = true;
    }
  }
  const stream = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      if (isSse) {
        // Decode in bounded blocks even when fetch yields a very large chunk.
        for (let i = 0; i < chunk.length; i += 64 * 1024) {
          sseChunk(decoder.decode(chunk.subarray(i, i + 64 * 1024), { stream: true }));
        }
      } else if (!discard) {
        byteCount += chunk.byteLength;
        if (byteCount <= jsonCap) pending += decoder.decode(chunk, { stream: true });
        else { pending = ""; discard = true; }
      }
      controller.enqueue(chunk);
    },
    flush() {
      if (isSse) {
        sseChunk(decoder.decode());
        if (pending || discard) sseLine();
        if (!discardEvent) readUsage(event.trim());
      } else if (!discard) {
        readUsage(pending + decoder.decode());
      }
      publish();
    },
  }));
  return new Response(stream, { status: response.status, statusText: response.statusText, headers: response.headers });
}
