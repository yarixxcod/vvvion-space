import { createFileRoute } from "@tanstack/react-router";
import { mobilePost } from "@/lib/mobile/http.server";
import { connectUsage } from "@/lib/mobile/money.server";

export const Route = createFileRoute("/api/mobile/v1/connect/usage")({
  server: { handlers: { POST: ({ request }) => mobilePost(request, "connect-usage", (actor, body) => connectUsage(actor.id, body)) } },
});
