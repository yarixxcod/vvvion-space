import { createFileRoute } from "@tanstack/react-router";
import { replyToCircleStory } from "@/lib/social/circle-story-links.server";

export const Route = createFileRoute("/api/circle/stories/$id/reply")({
  server: {
    handlers: {
      POST: ({ request, params }) => replyToCircleStory(request, params.id),
    },
  },
});
