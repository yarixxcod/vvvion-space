import { createFileRoute } from "@tanstack/react-router";
import { mobileChat } from "@/lib/mobile/chat.server";

export const Route = createFileRoute("/api/mobile/v1/chat")({
  server: { handlers: { POST: ({ request }) => mobileChat(request) } },
});
