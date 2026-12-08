import { createFileRoute } from "@tanstack/react-router";
import { mobileGet } from "@/lib/mobile/http.server";
import { loadMobileBank } from "@/lib/mobile/sections.server";

const handle = ({ request }: { request: Request }) =>
  mobileGet(request, "personal", (actor) => loadMobileBank(actor!.id));

export const Route = createFileRoute("/api/mobile/v1/bank")({
  server: { handlers: { GET: handle, HEAD: handle } },
});
