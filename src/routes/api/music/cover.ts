import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/music/cover")({
  server: { handlers: { GET: async ({ request }) => {
    const query = new URL(request.url).searchParams;
    const id = query.get("id") ?? "";
    const [{ coverOf, trackPicture }, { pictureResponse }] = await Promise.all([import("@/lib/music/catalog.server"), import("@/lib/music/photo.server")]);
    const track = query.get("track") ?? "";
    if (/^[\w-]{16,64}$/.test(track)) return pictureResponse(await trackPicture(track).catch(() => null), query.has("v"));
    return pictureResponse(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id) ? await coverOf(id).catch(() => null) : null, query.has("v"));
  } } },
});
