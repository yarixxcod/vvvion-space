import { createFileRoute } from "@tanstack/react-router";
import { readMobileWidgets } from "@/lib/mobile/community.server";
import { mobileGet } from "@/lib/mobile/http.server";

function widgets(request: Request) {
  return mobileGet(request, "personal", actor => readMobileWidgets(actor!.id));
}

export const Route = createFileRoute("/api/mobile/v1/apps/widgets")({
  server: { handlers: { GET: ({ request }) => widgets(request), HEAD: ({ request }) => widgets(request) } },
});
