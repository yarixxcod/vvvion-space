import { createFileRoute } from "@tanstack/react-router";
import { mobileGet, mobilePost } from "@/lib/mobile/http.server";
import { supportAct, supportFor } from "@/lib/mobile/support.server";

const read = ({ request }: { request: Request }) =>
  mobileGet(request, "personal", (actor) => supportFor(actor!.id, new URL(request.url).searchParams), { timeoutMs: 25_000 });

export const Route = createFileRoute("/api/mobile/v1/support")({
  server: { handlers: { GET: read, HEAD: read, POST: ({ request }) => mobilePost(request, "support", (actor, body) => supportAct(actor.id, body), 3_000_000) } },
});
