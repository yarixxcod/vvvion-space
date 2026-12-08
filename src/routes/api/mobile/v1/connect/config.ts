import { createFileRoute } from "@tanstack/react-router";
import { mobileConnectConfig } from "@/lib/mobile/connect.server";

export const Route = createFileRoute("/api/mobile/v1/connect/config")({
  server: { handlers: { POST: ({ request }) => mobileConnectConfig(request) } },
});
