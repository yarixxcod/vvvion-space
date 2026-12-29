import { createFileRoute } from "@tanstack/react-router";
import { aiSettingsAct, aiSettingsFor } from "@/lib/mobile/ai-settings.server";
import { mobileGet, mobilePost } from "@/lib/mobile/http.server";

const read = ({ request }: { request: Request }) => mobileGet(request, "personal", (actor) => aiSettingsFor(actor!.id), { timeoutMs: 20_000 });

export const Route = createFileRoute("/api/mobile/v1/ai/settings")({
  server: { handlers: { GET: read, HEAD: read, POST: ({ request }) => mobilePost(request, "ai-settings", (actor, body) => aiSettingsAct(actor.id, body)) } },
});
