import { createFileRoute } from "@tanstack/react-router";
import { apiKeysAct, apiKeysFor } from "@/lib/mobile/apikeys.server";
import { mobileGet, mobilePost } from "@/lib/mobile/http.server";

const read = ({ request }: { request: Request }) => mobileGet(request, "personal", (actor) => apiKeysFor(actor!.id), { timeoutMs: 20_000 });

export const Route = createFileRoute("/api/mobile/v1/apikeys")({
  server: { handlers: { GET: read, HEAD: read, POST: ({ request }) => mobilePost(request, "apikeys", (actor, body) => apiKeysAct(actor.id, body)) } },
});
