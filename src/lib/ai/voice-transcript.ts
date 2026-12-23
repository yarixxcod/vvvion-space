/** Text of recorded voice messages, kept in memory for this visit only. */
const known = new Map<string, Promise<string>>();
const MAX_BYTES = 8_000_000;
export const canTranscribe = (bytes?: number) => bytes === undefined || bytes <= MAX_BYTES;
export type TranscriptProblem = "busy" | "silent" | "failed";
export class TranscriptError extends Error {
  constructor(public readonly problem: TranscriptProblem) { super(problem); }
}

async function read(src: string, name: string): Promise<string> {
  const response = await fetch(src, { credentials: "same-origin", signal: AbortSignal.timeout(25_000) });
  if (!response.ok) throw new TranscriptError("failed");
  const blob = await response.blob();
  if (blob.size > MAX_BYTES) throw new TranscriptError("failed");
  const body = new FormData();
  body.set("file", new File([blob], name || "voice.ogg", { type: /^audio\//.test(blob.type) ? blob.type : "audio/ogg" }));
  const answer = await fetch("/api/transcribe", { method: "POST", body, credentials: "same-origin", signal: AbortSignal.timeout(65_000) });
  const json = (await answer.json().catch(() => ({}))) as { text?: unknown };
  if (answer.status === 429) throw new TranscriptError("busy");
  if (answer.status === 422) throw new TranscriptError("silent");
  const text = typeof json.text === "string" ? json.text.trim() : "";
  if (!answer.ok || !text) throw new TranscriptError("failed");
  return text;
}

/** `key` survives a new blob address for the same recording. */
export function voiceTranscript(key: string, src: string, name: string): Promise<string> {
  const hit = known.get(key);
  if (hit) return hit;
  const job = read(src, name).catch((error: unknown) => {
    known.delete(key);
    throw error instanceof TranscriptError ? error : new TranscriptError("failed");
  });
  if (known.size >= 100) known.delete(known.keys().next().value!);
  known.set(key, job);
  return job;
}
