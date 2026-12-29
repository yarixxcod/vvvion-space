import { createFileRoute } from "@tanstack/react-router";
import { mobileGet, mobilePost } from "@/lib/mobile/http.server";
import { mobileWallet, walletAct } from "@/lib/mobile/money.server";

const read = ({ request }: { request: Request }) =>
  mobileGet(request, "personal", (actor) => mobileWallet(actor!.id, new URL(request.url).searchParams), { timeoutMs: 12_000 });

export const Route = createFileRoute("/api/mobile/v1/bank")({
  server: { handlers: { GET: read, HEAD: read, POST: ({ request }) => mobilePost(request, "bank", (actor, body) => walletAct(actor.id, body, request)) } },
});
