import { copyDatabase, type DbLink } from "@/lib/backup/db-copy";
import { applyReport, createJob, failJob, readJob, withDb } from "@/lib/backup/jobs.server";
import { DB_STEP_DEFS, maskHost } from "@/lib/backup/plan";

/** Copies in the background of this process and tells about it in the same table that the move to a server uses. */
export async function startDbCopy(userId: string, sourceUrl: string, link: DbLink, replace: boolean): Promise<{ ok: true; id: string }> {
  const created = await withDb((db) => createJob(db, {
    userId, hostMasked: maskHost(link.host), sshPort: 0, sshUser: "", appPort: 0, publicUrl: "",
    options: { kind: "db", replace },
  }));
  if ("error" in created) throw new Error("Уже идёт другой перенос или копирование");
  void work(created.id, created.token, sourceUrl, link, replace);
  return { ok: true, id: created.id };
}

async function work(id: string, token: string, sourceUrl: string, link: DbLink, replace: boolean) {
  const steps = new Map<string, { key: string; status: string; percent: number; detail: string }>(DB_STEP_DEFS.map((step) => [step.key, { key: step.key, status: "pending", percent: 0, detail: "" }]));
  let canceled = false;
  let seq = 0;
  const report = (extra: Record<string, unknown> = {}) => withDb((db) => applyReport(db, token, { jobId: id, seq: (seq += 1), steps: [...steps.values()], ...extra }));
  const beat = setInterval(() => {
    void report().catch(() => undefined);
    void withDb((db) => readJob(db, id)).then((job) => { if (!job || job.status === "canceled") canceled = true; }).catch(() => undefined);
  }, 3000);
  try {
    const result = await copyDatabase(sourceUrl, link, { replace }, {
      canceled: () => canceled,
      step: (key, percent, detail) => {
        for (const step of steps.values()) {
          if (step.key === key) break;
          step.status = "done";
          step.percent = 100;
        }
        steps.set(key, { key, status: "running", percent: Math.min(99, percent), detail });
      },
    });
    clearInterval(beat);
    for (const step of steps.values()) { step.status = "done"; step.percent = 100; }
    await report({ result: { counts: result.tables.slice(0, 40), warnings: result.warnings }, logs: [{ level: "info", text: `Скопировано строк: ${result.rows}, таблиц: ${result.tables.length}` }] });
  } catch (error) {
    clearInterval(beat);
    if (!canceled) await withDb((db) => failJob(db, id, error instanceof Error ? error.message : "Копия не удалась")).catch(() => undefined);
  }
}
