import { createFileRoute } from "@tanstack/react-router";
import { mobilePost } from "@/lib/mobile/http.server";
import { aiAct } from "@/lib/mobile/ai.server";

export const Route = createFileRoute("/api/mobile/v1/ai/act")({
  server: { handlers: { POST: ({ request }) => mobilePost(request, "ai", (actor, body) => aiAct(actor.id, body)) } },
});
