import { createFileRoute } from "@tanstack/react-router";
import { mobileGet } from "@/lib/mobile/http.server";
import { mobileConfig } from "@/lib/mobile/catalog.server";

const read = ({ request }: { request: Request }) =>
  mobileGet(request, "public", () => mobileConfig, { cache: "public, max-age=60" });

export const Route = createFileRoute("/api/mobile/v1/config")({
  server: { handlers: { GET: read, HEAD: read } },
});
