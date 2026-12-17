import { createFileRoute } from "@tanstack/react-router";
import { voiceStudio } from "@/lib/voice-studio.server";
export const Route = createFileRoute("/api/voice-studio")({
  server: {
    handlers: {
      GET: ({ request }) => voiceStudio(request),
      POST: ({ request }) => voiceStudio(request),
    },
  },
});
