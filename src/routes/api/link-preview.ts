import { createFileRoute } from "@tanstack/react-router";
import { handleLinkPreview } from "@/lib/link-preview.server";
export const Route = createFileRoute("/api/link-preview")({
  server: { handlers: { GET: ({ request }) => handleLinkPreview(request) } },
});
