import { createFileRoute } from "@tanstack/react-router";
import { mobileGet } from "@/lib/mobile/http.server";
import { loadMobileSync } from "@/lib/mobile/sync.server";

const read = ({ request }: { request: Request }) =>
  mobileGet(request, "personal", actor => loadMobileSync(actor!.id, request));

export const Route = createFileRoute("/api/mobile/v1/sync")({
  server: { handlers: { GET: read, HEAD: read } },
});
