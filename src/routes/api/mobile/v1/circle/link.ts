import { createFileRoute } from "@tanstack/react-router";
import { circleLink } from "@/lib/mobile/circle.server";

const read = ({ request }: { request: Request }) =>
  circleLink(request);

export const Route = createFileRoute("/api/mobile/v1/circle/link")({
  server: { handlers: { GET: read, HEAD: read } },
});
