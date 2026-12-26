import { createFileRoute } from "@tanstack/react-router";
import { mobileGet } from "@/lib/mobile/http.server";
import { circleStoryList, circleStoryPublish } from "@/lib/mobile/circle.server";

const read = ({ request }: { request: Request }) =>
  mobileGet(request, "personal", (actor) => circleStoryList(actor!.id), { timeoutMs: 8_000 });

export const Route = createFileRoute("/api/mobile/v1/circle/stories")({
  server: { handlers: { GET: read, HEAD: read, POST: ({ request }: { request: Request }) => circleStoryPublish(request) } },
});
