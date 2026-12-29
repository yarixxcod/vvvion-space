import { createFileRoute } from "@tanstack/react-router";
import { mobileGet, mobilePost } from "@/lib/mobile/http.server";
import { loadMobileServices, mobileCities } from "@/lib/mobile/sections.server";

const handle = ({ request }: { request: Request }) =>
  mobileGet(request, "optional", (actor) => loadMobileServices(actor?.id ?? null, request), { cache: "public, max-age=30, s-maxage=600, stale-while-revalidate=600", ...(/[?&](?:map|news)=/.test(request.url) ? { timeoutMs: 20_000 } : {}) });

export const Route = createFileRoute("/api/mobile/v1/services")({
  server: { handlers: { GET: handle, HEAD: handle, POST: ({ request }) => mobilePost(request, "services", (actor, body) => mobileCities(actor.id, body)) } },
});
