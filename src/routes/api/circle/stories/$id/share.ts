import { createFileRoute } from "@tanstack/react-router";
import { circleStoryPublicShare } from "@/lib/social/circle-story-public.server";

export const Route = createFileRoute("/api/circle/stories/$id/share")({
  server: {
    handlers: {
      POST: ({ request, params }) => circleStoryPublicShare(request, params.id),
      GET: ({ request, params }) => circleStoryPublicShare(request, params.id),
      HEAD: ({ request, params }) => circleStoryPublicShare(request, params.id),
    },
  },
});
