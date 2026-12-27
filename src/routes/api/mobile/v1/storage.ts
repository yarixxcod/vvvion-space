import { createFileRoute } from "@tanstack/react-router";
import { mobileGet, mobilePost } from "@/lib/mobile/http.server";
import { storageAct, storageFor } from "@/lib/mobile/storage.server";

const read = ({ request }: { request: Request }) =>
  mobileGet(request, "personal", (actor) => storageFor(actor!.id, new URL(request.url).searchParams), { timeoutMs: 20_000 });

export const Route = createFileRoute("/api/mobile/v1/storage")({
  server: { handlers: { GET: read, HEAD: read, POST: ({ request }) => mobilePost(request, "storage", (actor, body) => storageAct(actor.id, body), 512 * 1024) } },
});
