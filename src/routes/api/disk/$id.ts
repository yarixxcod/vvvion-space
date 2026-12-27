import { createFileRoute } from "@tanstack/react-router";
import { readDiskFile } from "@/lib/social/disk";

export const Route = createFileRoute("/api/disk/$id")({
  server: {
    handlers: {
      GET: async ({ request, params }) => new URL(request.url).searchParams.get("small") === "1"
        ? (await import("@/lib/social/file-small.server")).smallOf(request, params.id, (asked) => readDiskFile(asked, params.id))
        : readDiskFile(request, params.id),
    },
  },
});
