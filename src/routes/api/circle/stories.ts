import { createFileRoute } from "@tanstack/react-router";
import { circleStories } from "@/lib/social/circle-stories.server";

export const Route = createFileRoute("/api/circle/stories")({
  server: {
    handlers: {
      GET: ({ request }) => circleStories(request),
      POST: ({ request }) => circleStories(request),
    },
  },
});
