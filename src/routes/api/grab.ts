import { createFileRoute } from "@tanstack/react-router";
import { auth } from "@/lib/auth/server";
import { coverAnswer, fileAnswer, grabAct, GrabError, taskOf } from "@/lib/social/grab.server";

const say = (body: unknown, status = 200) => Response.json(body, { status, headers: { "cache-control": "private, no-store" } });
async function own(request: Request, work: (userId: string) => unknown) {
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session?.user?.id) return say({ message: "Нужен аккаунт" }, 401);
  try { return say(await work(session.user.id)); } catch (error) {
    if (!(error instanceof GrabError)) console.error("[grab]", error instanceof Error ? error.message : error);
    return say({ message: error instanceof Error ? error.message : "Не скачалось" }, error instanceof GrabError ? error.status : 500);
  }
}
const read = ({ request }: { request: Request }) => {
  const params = new URL(request.url).searchParams;
  return params.has("file") ? fileAnswer(request, params) : params.has("cover") ? coverAnswer(params) : own(request, (userId) => taskOf(userId, params.get("task")));
};

export const Route = createFileRoute("/api/grab")({
  server: {
    handlers: {
      GET: read,
      HEAD: read,
      POST: ({ request }) => {
        // A page of another site may not start work here in the name of a person.
        if (request.headers.get("sec-fetch-site") === "cross-site" || !request.headers.get("content-type")?.startsWith("application/json")) return say({ message: "Запрос отклонён" }, 403);
        return own(request, async (userId) => grabAct(userId, await request.json().catch(() => ({})) as Record<string, unknown>));
      },
    },
  },
});
