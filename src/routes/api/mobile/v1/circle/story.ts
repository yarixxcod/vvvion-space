import { createFileRoute } from "@tanstack/react-router";
import { circleStoryMedia } from "@/lib/mobile/circle.server";

const read = ({ request }: { request: Request }) =>
  circleStoryMedia(request);

export const Route = createFileRoute("/api/mobile/v1/circle/story")({
  server: { handlers: { GET: read, HEAD: read } },
});
