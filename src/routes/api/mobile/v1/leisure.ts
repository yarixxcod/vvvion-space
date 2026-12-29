import { createFileRoute } from "@tanstack/react-router";
import { mobileGet, mobilePost } from "@/lib/mobile/http.server";
import { leisureAct, leisureFor } from "@/lib/mobile/leisure.server";

const read = ({ request }: { request: Request }) =>
  mobileGet(request, "personal", (actor) => leisureFor(actor!.id, new URL(request.url).searchParams), { timeoutMs: 25_000 });

/** A piece of a book in base64 or the picture of its cover is the biggest thing that comes here. */
const LIMIT = 2_400_000;

export const Route = createFileRoute("/api/mobile/v1/leisure")({
  server: { handlers: { GET: read, HEAD: read, POST: ({ request }) => mobilePost(request, "leisure", (actor, body) => leisureAct(actor.id, body), LIMIT) } },
});
