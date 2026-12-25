import { createFileRoute } from "@tanstack/react-router";
import { mobileGet } from "@/lib/mobile/http.server";
import { circleStickers } from "@/lib/mobile/circle.server";

const read = ({ request }: { request: Request }) =>
  mobileGet(request, "personal", (actor) => circleStickers(actor!.id));

export const Route = createFileRoute("/api/mobile/v1/circle/stickers")({
  server: { handlers: { GET: read, HEAD: read } },
});
