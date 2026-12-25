import { createFileRoute } from "@tanstack/react-router";
import { circleSticker } from "@/lib/mobile/circle.server";

export const Route = createFileRoute("/api/mobile/v1/circle/sticker")({
  server: { handlers: { POST: ({ request }) => circleSticker(request) } },
});
