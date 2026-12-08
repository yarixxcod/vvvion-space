import { createFileRoute } from "@tanstack/react-router";
import { mobileChatStop } from "@/lib/mobile/chat.server";

export const Route = createFileRoute("/api/mobile/v1/chat/stop")({
  server: { handlers: { POST: ({ request }) => mobileChatStop(request) } },
});
