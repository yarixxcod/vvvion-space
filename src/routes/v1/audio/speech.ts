import { createFileRoute } from "@tanstack/react-router";
import { corsPreflight } from "@/lib/api/cors";
import { methodNotAllowed } from "@/lib/api/http";
import { v1Speech } from "@/lib/api/videos.server";

export const Route = createFileRoute("/v1/audio/speech")({
  server: { handlers: { POST: ({ request }) => v1Speech(request), GET: () => methodNotAllowed("openai"), OPTIONS: () => corsPreflight() } },
});
