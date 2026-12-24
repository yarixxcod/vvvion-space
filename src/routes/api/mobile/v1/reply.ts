import { createFileRoute } from "@tanstack/react-router";
import { mobilePost } from "@/lib/mobile/http.server";
import { replyFromNotice } from "@/lib/mobile/reply.server";

export const Route = createFileRoute("/api/mobile/v1/reply")({
  server: { handlers: {
    POST: ({ request }) => mobilePost(request, "reply", (actor, body) => replyFromNotice(actor.id, body, request)),
  } },
});
