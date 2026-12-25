import { createFileRoute } from "@tanstack/react-router";
import { circleLive } from "@/lib/mobile/circle.server";

const read = ({ request }: { request: Request }) =>
  circleLive(request);

export const Route = createFileRoute("/api/mobile/v1/circle/stream")({
  server: { handlers: { GET: read } },
});
