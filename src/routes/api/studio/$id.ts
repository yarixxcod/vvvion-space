import { createFileRoute } from "@tanstack/react-router";
import { requireUserId } from "@/lib/auth/verify.server";
import { videoFile } from "@/lib/social/studio.server";

export const Route = createFileRoute("/api/studio/$id")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        let userId: string;
        try {
          userId = await requireUserId();
        } catch {
          return Response.json({ message: "Войдите в аккаунт" }, { status: 401, headers: { "cache-control": "no-store" } });
        }
        return videoFile(request, userId, params.id);
      },
    },
  },
});
