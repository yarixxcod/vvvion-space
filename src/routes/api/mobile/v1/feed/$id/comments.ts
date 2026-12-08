import { createFileRoute } from "@tanstack/react-router";
import { writeMobileComment } from "@/lib/mobile/community.server";
import { mobilePost } from "@/lib/mobile/http.server";

export const Route = createFileRoute("/api/mobile/v1/feed/$id/comments")({
  server: { handlers: {
    POST: ({ request, params }) => mobilePost(request, `feed:comments:${params.id}`, (actor, body) => writeMobileComment(actor.id, params.id, body)),
  } },
});
