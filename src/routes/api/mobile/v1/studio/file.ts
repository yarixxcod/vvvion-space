import { createFileRoute } from "@tanstack/react-router";
import { mobileGet } from "@/lib/mobile/http.server";

const read = ({ request }: { request: Request }) => mobileGet(request, "personal", async (actor) => {
  const { videoFile } = await import("@/lib/social/studio.server");
  return videoFile(request, actor!.id, new URL(request.url).searchParams.get("id") ?? "");
}, { timeoutMs: 60_000 });

export const Route = createFileRoute("/api/mobile/v1/studio/file")({ server: { handlers: { GET: read, HEAD: read } } });
