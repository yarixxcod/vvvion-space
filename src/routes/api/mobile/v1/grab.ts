import { createFileRoute } from "@tanstack/react-router";
import { mobileError, mobileGet, mobilePost } from "@/lib/mobile/http.server";
import { grabAct, GrabError, taskOf } from "@/lib/social/grab.server";

const plain = async <T>(work: () => T | Promise<T>): Promise<T> => {
  try { return await work(); } catch (error) { if (error instanceof GrabError) mobileError(error.status, error.message); throw error; }
};
const read = ({ request }: { request: Request }) => mobileGet(request, "personal", (actor) => plain(() => taskOf(actor!.id, new URL(request.url).searchParams.get("task"))));

export const Route = createFileRoute("/api/mobile/v1/grab")({
  server: { handlers: { GET: read, HEAD: read, POST: ({ request }) => mobilePost(request, "grab", (actor, body) => plain(() => grabAct(actor.id, body as Record<string, unknown>))) } },
});
