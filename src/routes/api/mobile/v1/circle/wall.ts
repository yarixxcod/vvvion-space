import { createFileRoute } from "@tanstack/react-router";
import { mobileGet } from "@/lib/mobile/http.server";
import { wallPublish, wallRead } from "@/lib/mobile/wall.server";

const read = ({ request }: { request: Request }) =>
  mobileGet(request, "personal", (actor) => wallRead(actor!.id, new URL(request.url).searchParams), { timeoutMs: 12_000 });

export const Route = createFileRoute("/api/mobile/v1/circle/wall")({
  server: { handlers: { GET: read, HEAD: read, POST: ({ request }: { request: Request }) => wallPublish(request) } },
});
