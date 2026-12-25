import { createFileRoute } from "@tanstack/react-router";
import { stickerPicture } from "@/lib/social/sticker-packs.server";

export const Route = createFileRoute("/api/sticker/$id")({
  server: { handlers: { GET: ({ params }) => stickerPicture(params.id) } },
});
