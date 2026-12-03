import { createFileRoute } from "@tanstack/react-router";
import { mobileRead } from "@/lib/mobile/read.server";

export const Route = createFileRoute("/api/mobile/v1/shop")({
  server: { handlers: { GET: ({ request }) => mobileRead(request, "shop") } },
});
