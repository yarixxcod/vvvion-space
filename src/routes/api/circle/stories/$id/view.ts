import { createFileRoute } from "@tanstack/react-router";
import { circleStoryViews } from "@/lib/social/circle-stories.server";

export const Route = createFileRoute("/api/circle/stories/$id/view")({
  server: { handlers: { POST: ({ request, params }) => circleStoryViews(request, params.id) } },
});
