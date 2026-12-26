import { createFileRoute } from "@tanstack/react-router";
import { mobileGet, mobilePost } from "@/lib/mobile/http.server";
import { spoken } from "@/lib/mobile/circle.server";
import { callAct, callRead } from "@/lib/calls/calls.server";

const read = ({ request }: { request: Request }) =>
  mobileGet(request, "personal", (actor) => spoken(() => callRead(request, actor!.id)), { timeoutMs: 30_000 });

// Used by the app and by the site itself: the same account rules for both.
export const Route = createFileRoute("/api/mobile/v1/calls")({
  server: { handlers: {
    GET: read, HEAD: read,
    POST: ({ request }) => mobilePost(request, "calls", (actor, body) => spoken(() => callAct(actor.id, body))),
  } },
});
