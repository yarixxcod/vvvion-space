import { createFileRoute } from "@tanstack/react-router";
import { mobileGet, mobilePost } from "@/lib/mobile/http.server";
import { accountAct, accountRead } from "@/lib/mobile/account.server";

export const Route = createFileRoute("/api/mobile/v1/account")({
  server: { handlers: {
    GET: ({ request }) => mobileGet(request, "personal", (actor) => accountRead(actor!, request), { timeoutMs: 10_000 }),
    POST: ({ request }) => mobilePost(request, "account", (actor, body) => accountAct(actor, body, request)),
  } },
});
