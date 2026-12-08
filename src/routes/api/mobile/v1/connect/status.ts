import { createFileRoute } from "@tanstack/react-router";
import { mobileConnectStatus } from "@/lib/mobile/connect.server";

export const Route = createFileRoute("/api/mobile/v1/connect/status")({
  server: { handlers: { GET: ({ request }) => mobileConnectStatus(request) } },
});
