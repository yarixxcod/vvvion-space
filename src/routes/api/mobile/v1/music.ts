import { createFileRoute } from "@tanstack/react-router";
import { mobileGet, mobilePost } from "@/lib/mobile/http.server";
import { musicAct, musicFor } from "@/lib/mobile/music.server";

const read = ({ request }: { request: Request }) =>
  mobileGet(request, "personal", (actor) => musicFor(actor!.id, new URL(request.url).searchParams), { timeoutMs: 25_000 });

export const Route = createFileRoute("/api/mobile/v1/music")({
  server: { handlers: { GET: read, HEAD: read, POST: ({ request }) => mobilePost(request, "music", (actor, body) => musicAct(actor.id, body)) } },
});
