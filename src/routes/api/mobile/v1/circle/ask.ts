import { createFileRoute } from "@tanstack/react-router";
import { mobilePost } from "@/lib/mobile/http.server";
import { circleAsk } from "@/lib/mobile/circle.server";

export const Route = createFileRoute("/api/mobile/v1/circle/ask")({
  server: { handlers: { POST: ({ request }) => mobilePost(request, "circle-ask", (actor, body) => circleAsk(actor.id, body)) } },
});
