import { createFileRoute } from "@tanstack/react-router";
import { mobileGet } from "@/lib/mobile/http.server";
import { loadMobileModels } from "@/lib/mobile/catalog.server";

const read = ({ request }: { request: Request }) =>
  mobileGet(request, "public", () => loadMobileModels(), { cache: "no-cache" });

export const Route = createFileRoute("/api/mobile/v1/models")({
  server: { handlers: { GET: read, HEAD: read } },
});
