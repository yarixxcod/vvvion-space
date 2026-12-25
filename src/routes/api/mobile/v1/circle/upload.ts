import { createFileRoute } from "@tanstack/react-router";
import { circleUpload } from "@/lib/mobile/circle.server";

export const Route = createFileRoute("/api/mobile/v1/circle/upload")({
  server: { handlers: { POST: ({ request }) => circleUpload(request) } },
});
