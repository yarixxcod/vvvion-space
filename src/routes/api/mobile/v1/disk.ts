import { createFileRoute } from "@tanstack/react-router";
import { mobileGet } from "@/lib/mobile/http.server";
import { loadMobileDisk } from "@/lib/mobile/sections.server";

const handle = ({ request }: { request: Request }) =>
  mobileGet(request, "personal", (actor) => loadMobileDisk(actor!.id, new URL(request.url).searchParams.get("path") ?? "/"));

export const Route = createFileRoute("/api/mobile/v1/disk")({
  server: { handlers: { GET: handle, HEAD: handle } },
});
