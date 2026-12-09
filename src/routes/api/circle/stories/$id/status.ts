import { createFileRoute } from "@tanstack/react-router";
import { readCircleStoryStatus } from "@/lib/social/circle-story-links.server";

export const Route = createFileRoute("/api/circle/stories/$id/status")({
  server: {
    handlers: {
      GET: ({ request, params }) => readCircleStoryStatus(request, params.id),
    },
  },
});
