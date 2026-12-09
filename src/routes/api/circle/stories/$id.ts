import { createFileRoute } from "@tanstack/react-router";
import { circleStory } from "@/lib/social/circle-stories.server";

export const Route = createFileRoute("/api/circle/stories/$id")({
  server: {
    handlers: {
      GET: ({ request, params }) => circleStory(request, params.id),
      HEAD: ({ request, params }) => circleStory(request, params.id),
      DELETE: ({ request, params }) => circleStory(request, params.id),
    },
  },
});
