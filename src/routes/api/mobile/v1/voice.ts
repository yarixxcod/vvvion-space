import { createFileRoute } from "@tanstack/react-router";
import { reader } from "@/lib/mobile/circle.server";
import { mobileErrorReply, mobileGet, mobileMutationAllowed } from "@/lib/mobile/http.server";

const read = ({ request }: { request: Request }) => mobileGet(request, "personal", async (actor) => (await import("@/lib/voice-studio.server")).voiceState(actor!.id), { timeoutMs: 12_000 });

/** The sound itself is the answer, so nothing of it is kept for a repeated request. */
async function make({ request }: { request: Request }) {
  if (!mobileMutationAllowed(request)) return mobileErrorReply(request, 403, "Запрос не с доверенного адреса приложения");
  const userId = await reader(request);
  if (userId instanceof Response) return userId;
  try {
    const { voiceMake, VOICE_SAID } = await import("@/lib/voice-studio.server");
    const reply = await voiceMake(userId, request.body, request.signal);
    if (reply.ok) return reply;
    const { code } = await reply.json() as { code?: string };
    return mobileErrorReply(request, reply.status === 502 ? 503 : reply.status, VOICE_SAID[code ?? ""] ?? "Не удалось создать аудио. Попробуйте позже");
  } catch { return mobileErrorReply(request, 503, "Не удалось создать аудио. Попробуйте позже"); }
}

export const Route = createFileRoute("/api/mobile/v1/voice")({ server: { handlers: { GET: read, HEAD: read, POST: make } } });
