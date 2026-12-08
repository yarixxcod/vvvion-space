import { createFileRoute } from "@tanstack/react-router";
import { mobileGet } from "@/lib/mobile/http.server";
import { loadMobileShop } from "@/lib/mobile/sections.server";

const handle = ({ request }: { request: Request }) =>
  mobileGet(request, "optional", (actor) => loadMobileShop(actor?.id ?? null));

export const Route = createFileRoute("/api/mobile/v1/shop")({
  server: { handlers: { GET: handle, HEAD: handle } },
});
