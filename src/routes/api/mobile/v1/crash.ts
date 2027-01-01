import { createFileRoute } from "@tanstack/react-router";
import { mobileCrash } from "@/lib/mobile/crash.server";

export const Route = createFileRoute("/api/mobile/v1/crash")({ server: { handlers: { POST: ({ request }) => mobileCrash(request) } } });
