import { createFileRoute } from "@tanstack/react-router";
import { handleCircleStream } from "@/lib/social/circle-realtime.server";

export const Route = createFileRoute("/api/circle-stream")({
  server: {
    handlers: {
      GET: ({ request }) => handleCircleStream(request),
    },
  },
});
