import { ModelReactionGate, type ChatReaction } from "./question-like";
import type { VoiceTone } from "./voice-reply";
import type { ChatFile } from "./types";

const decoder = new TextDecoder();
const encoder = new TextEncoder();

function frame(event: string, data: unknown) {
  return encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

/** Application SSE producers emit complete records. Keep the private response
 * marker out of text and publish a validated selection only at completion. */
export function modelReactionStream(
  stream: ReadableStream<Uint8Array>,
  complete: (candidate: ChatReaction | undefined) => ChatReaction | undefined,
  onText: (text: string) => void,
  onVoice?: (tone: VoiceTone) => Promise<ChatFile | undefined>,
): ReadableStream<Uint8Array> {
  const gate = new ModelReactionGate();
  let terminal = false;
  let failed = false;
  let hadText = false;
  return stream.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    async transform(chunk, controller) {
      const records = decoder.decode(chunk).trimEnd().split("\n\n");
      for (const record of records) {
        if (!record) continue;
        if (record.startsWith("event: delta\ndata: ")) {
          let data: { text?: unknown } | undefined;
          try { data = JSON.parse(record.slice(19)); } catch { /* not a chat delta */ }
          if (!terminal && typeof data?.text === "string") {
            const text = gate.push(data.text);
            if (text) { onText(text); controller.enqueue(frame("delta", { text })); }
            hadText ||= Boolean(text.trim());
          }
          continue;
        }
        if (record.startsWith("event: error\n")) failed = true;
        if (record.startsWith("event: done\n") && !terminal) {
          terminal = true;
          const ending = gate.finish();
          if (ending.text) { onText(ending.text); controller.enqueue(frame("delta", { text: ending.text })); }
          const reaction = complete(!failed && (hadText || ending.text.trim()) ? ending.reaction : undefined);
          if (reaction) controller.enqueue(frame("reaction", { reaction }));
          if (ending.voice && onVoice && !failed && (hadText || ending.text.trim())) {
            const voice = await onVoice(ending.voice).catch(() => undefined);
            if (voice) controller.enqueue(frame("voice", { file: voice }));
          }
        }
        controller.enqueue(encoder.encode(record + "\n\n"));
      }
    },
    flush(controller) {
      if (terminal) return;
      const ending = gate.finish();
      if (ending.text) { onText(ending.text); controller.enqueue(frame("delta", { text: ending.text })); }
      complete(undefined);
    },
  }));
}
