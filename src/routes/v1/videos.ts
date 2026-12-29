import { createFileRoute } from "@tanstack/react-router";
import { v1Videos, videoPreflight } from "@/lib/api/videos.server";

export const Route = createFileRoute("/v1/videos")({
  server: { handlers: { GET: ({ request }) => v1Videos(request, ""), POST: ({ request }) => v1Videos(request, ""), OPTIONS: () => videoPreflight() } },
});
