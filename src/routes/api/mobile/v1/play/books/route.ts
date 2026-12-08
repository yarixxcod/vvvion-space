import { createFileRoute } from "@tanstack/react-router";
import { readMobileBooks } from "@/lib/mobile/community.server";
import { mobileGet } from "@/lib/mobile/http.server";

function books(request: Request) {
  return mobileGet(request, "personal", actor => readMobileBooks(actor!.id));
}

export const Route = createFileRoute("/api/mobile/v1/play/books")({
  server: { handlers: { GET: ({ request }) => books(request), HEAD: ({ request }) => books(request) } },
});
