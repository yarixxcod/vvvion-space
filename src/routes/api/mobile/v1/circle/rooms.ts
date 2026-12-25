import { createFileRoute } from "@tanstack/react-router";
import { mobileGet } from "@/lib/mobile/http.server";
import { circleHome } from "@/lib/mobile/circle.server";

const read = ({ request }: { request: Request }) =>
  mobileGet(request, "personal", (actor) => circleHome(actor!), { timeoutMs: 8_000 });

export const Route = createFileRoute("/api/mobile/v1/circle/rooms")({
  server: { handlers: { GET: read, HEAD: read } },
});
