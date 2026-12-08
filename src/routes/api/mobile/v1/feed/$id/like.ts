import { createFileRoute } from "@tanstack/react-router";
import { writeMobileLike } from "@/lib/mobile/community.server";
import { mobilePost } from "@/lib/mobile/http.server";

export const Route = createFileRoute("/api/mobile/v1/feed/$id/like")({
  server: { handlers: {
    POST: ({ request, params }) => mobilePost(request, `feed:like:${params.id}`, (actor, body) => writeMobileLike(actor.id, params.id, body)),
  } },
});
