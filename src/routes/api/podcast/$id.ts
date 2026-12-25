import { createFileRoute } from "@tanstack/react-router";
import { podcastAudio } from "@/lib/podcasts/podcasts.server";

export const Route = createFileRoute("/api/podcast/$id")({
  server: { handlers: { GET: ({ request, params }) => podcastAudio(request, params.id) } },
});
