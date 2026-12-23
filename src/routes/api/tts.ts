import { createFileRoute } from "@tanstack/react-router";
import { speakText, speechReady } from "@/lib/ai/tts.server";
import { clientAddress } from "@/lib/mirror-identity.server";

const WINDOW_MS = 10 * 60_000;
/** Characters, not requests: a reply is voiced in several short parts. */
const MAX_CHARS = 60_000;
const spent = new Map<string, { chars: number; reset: number }>();

function allow(address: string, chars: number) {
  const now = Date.now();
  if (spent.size > 5_000) for (const [key, row] of spent) if (row.reset < now) spent.delete(key);
  const row = spent.get(address);
  if (!row || row.reset < now) {
    spent.set(address, { chars, reset: now + WINDOW_MS });
    return true;
  }
  if (row.chars + chars > MAX_CHARS) return false;
  row.chars += chars;
  return true;
}

export const Route = createFileRoute("/api/tts")({
  server: {
    handlers: {
      GET: () => speechReady(),
      POST: async ({ request }) => {
        let body: unknown = {};
        try {
          body = await request.json();
        } catch {
          body = {};
        }
        const raw = body && typeof body === "object" ? (body as { text?: unknown }).text : "";
        const text = typeof raw === "string" ? raw.slice(0, 8_000) : "";
        if (!allow(clientAddress(request, "local").slice(0, 80), Math.min(text.length, 2_500)))
          return Response.json({ message: "Слишком много озвучки подряд. Подождите пару минут." }, { status: 429, headers: { "cache-control": "no-store" } });
        return speakText(text, request.signal);
      },
    },
  },
});
