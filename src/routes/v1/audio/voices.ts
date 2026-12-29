import { createFileRoute } from "@tanstack/react-router";
import { corsPreflight } from "@/lib/api/cors";
import { v1Voices } from "@/lib/api/videos.server";

export const Route = createFileRoute("/v1/audio/voices")({
  server: { handlers: { GET: ({ request }) => v1Voices(request), OPTIONS: () => corsPreflight() } },
});
