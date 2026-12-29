import { createFileRoute } from "@tanstack/react-router";
import { requireUserId } from "@/lib/auth/verify.server";
import { videoFile } from "@/lib/social/studio.server";

export const Route = createFileRoute("/api/studio/$id")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        // A gateway reads a source clip or a frame by a short-lived signed address, without an account.
        const open = params.id.startsWith("frame-") || new URL(request.url).searchParams.has("sign");
        const userId = open ? null : await requireUserId().catch(() => null);
        return videoFile(request, userId, params.id);
      },
    },
  },
});
