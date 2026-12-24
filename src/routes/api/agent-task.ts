import { createFileRoute } from "@tanstack/react-router";
import { requireUserId } from "@/lib/auth/verify.server";
import { checkChatRate } from "@/lib/ai/chat-rate.server";

const reply = (status: number, body: unknown) => Response.json(body, { status, headers: { "cache-control": "private, no-store" } });

async function owner(): Promise<string | null> {
  try { return await requireUserId(); } catch { return null; }
}

/** GET: one job by id (with `rev` it answers "same" when nothing changed) or the person's recent jobs. */
export const Route = createFileRoute("/api/agent-task")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const userId = await owner();
        if (!userId) return reply(401, { message: "Войдите в аккаунт" });
        const { listTasks, readTask } = await import("@/lib/ai/tasks/run.server");
        const query = new URL(request.url).searchParams;
        const id = query.get("id");
        if (!id) return reply(200, { tasks: await listTasks(userId) });
        const rev = Number(query.get("rev"));
        const task = await readTask(userId, id, query.has("rev") && Number.isInteger(rev) ? rev : undefined);
        if (!task) return reply(404, { message: "Задание не найдено" });
        return reply(200, task === "same" ? { same: true } : { task });
      },
      POST: async ({ request }) => {
        const userId = await owner();
        if (!userId) return reply(401, { message: "Войдите в аккаунт" });
        if (!(request.headers.get("content-type") || "").includes("application/json")) return reply(415, { message: "Ожидался JSON" });
        if ((await checkChatRate(`agent-task:${userId}`, 60)) !== 200) return reply(429, { message: "Слишком часто. Подождите немного." });
        const raw = await request.text();
        if (raw.length > 8_000) return reply(413, { message: "Слишком длинный ответ" });
        let body: Record<string, unknown>;
        try { body = JSON.parse(raw) as Record<string, unknown>; } catch { return reply(400, { message: "Некорректный JSON" }); }
        const id = typeof body?.id === "string" ? body.id : "";
        const { answerTask, resumeTask, stopTask } = await import("@/lib/ai/tasks/run.server");
        if (body.action === "stop") return reply(200, { ok: await stopTask(userId, id) });
        if (body.action === "answer") {
          const ok = await answerTask(userId, id, {
            questionId: typeof body.questionId === "string" ? body.questionId : "",
            choice: typeof body.choice === "string" ? body.choice : undefined,
            text: typeof body.text === "string" ? body.text : undefined,
          });
          return ok ? reply(200, { ok }) : reply(409, { message: "На этот вопрос уже ответили" });
        }
        if (body.action === "resume") {
          const result = await resumeTask(userId, id);
          return "ok" in result ? reply(200, result) : reply(409, { message: result.error === "missing" ? "Продолжить это задание нельзя" : result.error });
        }
        return reply(400, { message: "Неизвестное действие" });
      },
    },
  },
});
