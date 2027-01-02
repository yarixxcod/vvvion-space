import { createFileRoute } from "@tanstack/react-router";

/** A song of the the service account that the person who asks has connected. Nobody else gets it, whatever address they know. */
async function listen({ request, params }: { request: Request; params: { id: string } }): Promise<Response> {
  const [{ requireUser }, { isTrackId }, online] = await Promise.all([import("@/lib/social/mega-http"), import("@/lib/music/online-core"), import("@/lib/music/online.server")]);
  const user = await requireUser(request);
  if (user instanceof Response) return user;
  const missing = () => Response.json({ message: "Трек не найден" }, { status: 404, headers: { "cache-control": "no-store" } });
  if (!isTrackId(params.id) || !(await online.onlineOn(user))) return missing();
  if (new URL(request.url).searchParams.get("info") === "1") {
    const card = await online.onlineCard(user, params.id).catch(() => null);
    return card ? Response.json(card, { headers: { "cache-control": "private, no-store" } }) : missing();
  }
  // Apps before 4.30 keep every song on the phone. These are only played.
  if (/; wv\)/.test(request.headers.get("user-agent") ?? "") && request.headers.get("x-vv-stream") !== "1") return missing();
  return online.giveOnline(request, user, params.id);
}

export const Route = createFileRoute("/api/online/$id")({ server: { handlers: { GET: listen, HEAD: listen } } });
