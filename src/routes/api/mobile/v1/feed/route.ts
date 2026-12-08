import { createFileRoute } from "@tanstack/react-router";
import { readMobileFeed } from "@/lib/mobile/community.server";
import { mobileGet } from "@/lib/mobile/http.server";

function feed(request: Request) {
  const { searchParams } = new URL(request.url);
  const limit = searchParams.get("limit");
  return mobileGet(request, "personal", actor => readMobileFeed(actor!.id, {
    cursor: searchParams.get("cursor"),
    limit: limit == null ? undefined : Number(limit),
  }));
}

export const Route = createFileRoute("/api/mobile/v1/feed")({
  server: { handlers: { GET: ({ request }) => feed(request), HEAD: ({ request }) => feed(request) } },
});
