import { createFileRoute } from "@tanstack/react-router";
import { spoken } from "@/lib/mobile/circle.server";
import { mobileGet, mobilePost } from "@/lib/mobile/http.server";
import { petAction } from "@/lib/pet/pet";
import { drawLook, lookJob, lookShelf } from "@/lib/pet/look.server";
import { petAct, petState } from "@/lib/pet/pet.server";

/** `?look=` is a drawing by its number, `?look=all` is the shelf of the looks. */
const read = ({ request }: { request: Request }) => mobileGet(request, "personal", (actor): Promise<unknown> => {
  const look = new URL(request.url).searchParams.get("look");
  return look === null ? petState(actor!.id) : spoken<unknown>(async () => (look === "all" ? lookShelf(actor!.id) : lookJob(actor!.id, look)));
}, { timeoutMs: 20_000 });

export const Route = createFileRoute("/api/mobile/v1/pet")({
  server: { handlers: { GET: read, HEAD: read, POST: ({ request }) => mobilePost(request, "pet", (actor, body) => spoken(async () => (body.action === "look-draw" ? drawLook(actor.id, body.text, body.image) : petAct(actor.id, petAction(body)))), 1_900_000) } },
});
