import { createFileRoute } from "@tanstack/react-router";
import { accountAvatar } from "@/lib/mobile/account.server";

export const Route = createFileRoute("/api/mobile/v1/avatar")({ server: { handlers: { POST: ({ request }) => accountAvatar(request) } } });
