import { createFileRoute } from "@tanstack/react-router";
import { mobileGet } from "@/lib/mobile/http.server";
import { searchFor } from "@/lib/mobile/search.server";

const read = ({ request }: { request: Request }) =>
  mobileGet(request, "optional", (actor) => searchFor(actor?.id ?? null, new URL(request.url).searchParams), { cache: "private, no-store", timeoutMs: 15_000 });

export const Route = createFileRoute("/api/mobile/v1/search")({
  server: { handlers: { GET: read, HEAD: read } },
});
