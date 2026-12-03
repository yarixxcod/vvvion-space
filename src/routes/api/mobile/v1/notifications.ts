import { createFileRoute } from "@tanstack/react-router";
import { mobileRead } from "@/lib/mobile/read.server";

export const Route = createFileRoute("/api/mobile/v1/notifications")({
  server: { handlers: { GET: ({ request }) => mobileRead(request, "notifications") } },
});
