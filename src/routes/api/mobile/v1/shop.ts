import { createFileRoute } from "@tanstack/react-router";
import { mobileGet, mobilePost } from "@/lib/mobile/http.server";
import { mobileShop, shopAct } from "@/lib/mobile/money.server";

const read = ({ request }: { request: Request }) =>
  mobileGet(request, "optional", (actor) => mobileShop(actor?.id ?? null), { timeoutMs: 10_000 });

export const Route = createFileRoute("/api/mobile/v1/shop")({
  server: { handlers: { GET: read, HEAD: read, POST: ({ request }) => mobilePost(request, "shop", (actor, body) => shopAct(actor.id, body)) } },
});
