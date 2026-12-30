import { createFileRoute } from "@tanstack/react-router";
import { mobileGet, mobilePost } from "@/lib/mobile/http.server";
import { calendarAct, calendarFor } from "@/lib/mobile/calendar.server";

const read = ({ request }: { request: Request }) =>
  mobileGet(request, "personal", (actor) => calendarFor(actor!.id, new URL(request.url).searchParams), { timeoutMs: 20_000 });

export const Route = createFileRoute("/api/mobile/v1/calendar")({
  server: { handlers: { GET: read, HEAD: read, POST: ({ request }) => mobilePost(request, "calendar", (actor, body) => calendarAct(actor.id, body)) } },
});
