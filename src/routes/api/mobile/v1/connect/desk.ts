import { createFileRoute } from "@tanstack/react-router";
import { mobileGet, mobilePost } from "@/lib/mobile/http.server";
import { connectAct, connectDesk } from "@/lib/mobile/money.server";

const read = ({ request }: { request: Request }) => mobileGet(request, "personal", (actor) => connectDesk(actor!.id), { timeoutMs: 10_000 });

export const Route = createFileRoute("/api/mobile/v1/connect/desk")({
  server: { handlers: { GET: read, HEAD: read, POST: ({ request }) => mobilePost(request, "connect-desk", (actor, body) => connectAct(actor.id, body, request)) } },
});
