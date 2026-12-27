import { createFileRoute } from "@tanstack/react-router";
import { storageUpload } from "@/lib/mobile/storage.server";

export const Route = createFileRoute("/api/mobile/v1/storage/upload")({
  server: { handlers: { POST: ({ request }) => storageUpload(request) } },
});
