import { createFileRoute } from "@tanstack/react-router";
import { mobileGet } from "@/lib/mobile/http.server";
import { loadMobileMe } from "@/lib/mobile/catalog.server";

const read = ({ request }: { request: Request }) =>
  mobileGet(request, "personal", (actor) => loadMobileMe(actor!));

export const Route = createFileRoute("/api/mobile/v1/me")({
  server: { handlers: { GET: read, HEAD: read } },
});
