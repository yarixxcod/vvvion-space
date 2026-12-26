import { createFileRoute } from "@tanstack/react-router";
import { noticeLive } from "@/lib/mobile/circle.server";

export const Route = createFileRoute("/api/mobile/v1/notices")({
  server: { handlers: { GET: ({ request }) => noticeLive(request) } },
});
