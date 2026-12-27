import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/music/artist")({
  server: { handlers: { GET: async ({ request }) => {
    const query = new URL(request.url).searchParams;
    const { artistPhoto, pictureResponse } = await import("@/lib/music/photo.server");
    return pictureResponse(await artistPhoto((query.get("key") ?? "").slice(0, 120)).catch(() => null), query.has("v"));
  } } },
});
