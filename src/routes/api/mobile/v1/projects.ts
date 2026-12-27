import { createFileRoute } from "@tanstack/react-router";
import { mobileGet, mobilePost } from "@/lib/mobile/http.server";
import { projectsAct, projectsFor } from "@/lib/mobile/projects.server";

const read = ({ request }: { request: Request }) =>
  mobileGet(request, "personal", (actor) => projectsFor(actor!.id, new URL(request.url).searchParams), { timeoutMs: 20_000 });

export const Route = createFileRoute("/api/mobile/v1/projects")({
  server: { handlers: { GET: read, HEAD: read, POST: ({ request }) => mobilePost(request, "projects", (actor, body) => projectsAct(actor.id, body)) } },
});
