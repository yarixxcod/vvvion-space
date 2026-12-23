import { ModelReactionGate, isVoiceTone, type ChatReaction } from "./question-like";
import type { VoiceTone } from "./voice-reply";
import type { ChatFile } from "./types";

const decoder = new TextDecoder();
const encoder = new TextEncoder();

/** Longer text is not a voice message, so it is shown as it is written. */
const MAX_HELD = 420;
const LEAD = "[[voice:";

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
  // A reply that opens with a voice marker is held back and arrives as a voice
  // message, or as ordinary text when no audio could be made.
  let lead: string | null = onVoice ? "" : null;
  let leadTone: VoiceTone | undefined;
  let held: string | null = null;
  let previewed = false;
  type Out = TransformStreamDefaultController<Uint8Array>;
  const show = (text: string, controller: Out) => {
    if (!text) return;
    onText(text);
    if (held !== null) {
      held += text;
      if (held.length > MAX_HELD) release(controller);
    } else controller.enqueue(frame("delta", { text }));
  };
  const release = (controller: Out) => {
    const text = held;
    held = null;
    if (text) controller.enqueue(frame("delta", { text }));
  };
  const openLead = (piece: string, controller: Out): string => {
    if (lead === null) return piece;
    lead += piece;
    const start = lead.trimStart();
    const found = /^\[\[voice:([a-z]{1,20})\]\][ \t]*\r?\n+/i.exec(start);
    const tone = found?.[1]?.toLowerCase();
    if (found) {
      lead = null;
      if (!isVoiceTone(tone)) return start.slice(found[0].length);
      leadTone = tone;
      held = "";
      if (!previewed) { previewed = true; controller.enqueue(frame("voicing", {})); }
      return start.slice(found[0].length);
    }
    if (start.length < 64 && !start.includes("\n") && (LEAD.startsWith(start.toLowerCase()) || start.toLowerCase().startsWith(LEAD))) return "";
    const text = lead;
    lead = null;
    return text;
  };
  return stream.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    async transform(chunk, controller) {
      const records = decoder.decode(chunk).trimEnd().split("\n\n");
      for (const record of records) {
        if (!record) continue;
        if (record.startsWith("event: delta\ndata: ")) {
          let data: { text?: unknown } | undefined;
          try { data = JSON.parse(record.slice(19)); } catch { /* not a chat delta */ }
          if (!terminal && typeof data?.text === "string") {
            const text = gate.push(openLead(data.text, controller));
            show(text, controller);
            hadText ||= Boolean(text.trim());
          }
          continue;
        }
        if (record.startsWith("event: error\n")) { failed = true; release(controller); }
        if (record.startsWith("event: done\n") && !terminal) {
          terminal = true;
          if (lead) show(gate.push(lead), controller);
          lead = null;
          const ending = gate.finish();
          show(ending.text, controller);
          const reaction = complete(!failed && (hadText || ending.text.trim()) ? ending.reaction : undefined);
          if (reaction) controller.enqueue(frame("reaction", { reaction }));
          const tone = held !== null ? leadTone : ending.voice;
          if (tone && onVoice && !failed && (hadText || ending.text.trim())) {
            const voice = await onVoice(tone).catch(() => undefined);
            // The file goes first, so the client never flashes the text.
            if (voice) controller.enqueue(frame("voice", { file: voice }));
          }
          release(controller);
        }
        controller.enqueue(encoder.encode(record + "\n\n"));
      }
    },
    flush(controller) {
      if (terminal) return;
      if (lead) show(gate.push(lead), controller);
      show(gate.finish().text, controller);
      release(controller);
      complete(undefined);
    },
  }));
}
