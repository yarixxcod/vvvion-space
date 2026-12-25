import { createFileRoute } from "@tanstack/react-router";
import { mobileGet } from "@/lib/mobile/http.server";
import { aiChat } from "@/lib/mobile/ai.server";

const read = ({ request }: { request: Request }) =>
  mobileGet(request, "personal", (actor) => aiChat(actor!.id, new URL(request.url).searchParams), { timeoutMs: 8_000 });

export const Route = createFileRoute("/api/mobile/v1/ai/chat")({
  server: { handlers: { GET: read, HEAD: read } },
});
