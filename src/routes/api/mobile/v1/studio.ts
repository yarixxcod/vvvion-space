import { createFileRoute } from "@tanstack/react-router";
import { mobileGet, mobilePost } from "@/lib/mobile/http.server";
import { studioAct, studioRead } from "@/lib/mobile/studio.server";

const read = ({ request }: { request: Request }) => mobileGet(request, "personal", (actor) => studioRead(actor!, new URL(request.url).searchParams), { timeoutMs: 25_000 });

export const Route = createFileRoute("/api/mobile/v1/studio")({
  server: { handlers: { GET: read, HEAD: read, POST: ({ request }) => mobilePost(request, "studio", (actor, body) => studioAct(actor, body), 12_500_000) } },
});
