import { createFileRoute } from "@tanstack/react-router";
import { spoken } from "@/lib/mobile/circle.server";
import { mobileGet, mobilePost } from "@/lib/mobile/http.server";
import { petAction } from "@/lib/pet/pet";
import { petAct, petState } from "@/lib/pet/pet.server";

const read = ({ request }: { request: Request }) => mobileGet(request, "personal", (actor) => petState(actor!.id), { timeoutMs: 20_000 });

export const Route = createFileRoute("/api/mobile/v1/pet")({
  server: { handlers: { GET: read, HEAD: read, POST: ({ request }) => mobilePost(request, "pet", (actor, body) => spoken(async () => petAct(actor.id, petAction(body)))) } },
});
