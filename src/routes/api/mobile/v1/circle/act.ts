import { createFileRoute } from "@tanstack/react-router";
import { mobilePost } from "@/lib/mobile/http.server";
import { circleAct } from "@/lib/mobile/circle.server";

export const Route = createFileRoute("/api/mobile/v1/circle/act")({
  server: { handlers: { POST: ({ request }) => mobilePost(request, "circle", (actor, body) => circleAct(actor.id, body)) } },
});
