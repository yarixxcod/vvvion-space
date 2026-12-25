import { createFileRoute } from "@tanstack/react-router";
import { mobileGet } from "@/lib/mobile/http.server";
import { circleShelf } from "@/lib/mobile/circle.server";

const read = ({ request }: { request: Request }) =>
  mobileGet(request, "personal", (actor) => circleShelf(actor!.id, new URL(request.url).searchParams), { timeoutMs: 8_000 });

export const Route = createFileRoute("/api/mobile/v1/circle/shelf")({
  server: { handlers: { GET: read, HEAD: read } },
});
