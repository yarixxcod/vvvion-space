import { createFileRoute } from "@tanstack/react-router";
import { mobileGet } from "@/lib/mobile/http.server";
import { circlePeek } from "@/lib/mobile/circle.server";

const read = ({ request }: { request: Request }) =>
  mobileGet(request, "personal", (actor) => circlePeek(actor!.id, new URL(request.url).searchParams), { timeoutMs: 8_000 });

export const Route = createFileRoute("/api/mobile/v1/circle/peek")({
  server: { handlers: { GET: read, HEAD: read } },
});
