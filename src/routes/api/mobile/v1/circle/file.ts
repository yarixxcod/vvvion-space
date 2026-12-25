import { createFileRoute } from "@tanstack/react-router";
import { circleFile } from "@/lib/mobile/circle.server";

const read = ({ request }: { request: Request }) =>
  circleFile(request);

export const Route = createFileRoute("/api/mobile/v1/circle/file")({
  server: { handlers: { GET: read, HEAD: read } },
});
