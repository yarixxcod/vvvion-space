import { getSql } from "@/lib/db";
import { dueSince, JOBS, type JobName } from "./schedule.ts";

const work: Record<JobName, () => Promise<unknown>> = {
  calendar: () => import("@/lib/calendar/http.server").then((mod) => mod.sendCalendarReminders()),
  payments: () => import("@/lib/pay/topup.server").then((mod) => mod.reconcilePending()),
  "payments-full": () => import("@/lib/pay/topup.server").then((mod) => mod.reconcilePending(true)),
  daily: () => import("./daily.server").then((mod) => mod.runDailyJobs()),
  seal: () => Promise.all([import("@/lib/seal/seal-work.server").then((mod) => mod.sealOn()), import("@/lib/seal/secrets-work.server").then((mod) => mod.lockSecrets())]),
  pet: () => import("@/lib/pet/pet.server").then((mod) => mod.remindPets()),
};

const LIMIT_MS = 15 * 60_000;
const running = new Map<JobName, number>();
let announced = false;

async function runJob(name: JobName, since: Date, now: Date) {
  const sql = await getSql();
  const claimed = await sql<{ name: string }>`
    update scheduled_jobs set started_at = ${now.toISOString()}::timestamptz
    where name = ${name} and started_at < ${since.toISOString()}::timestamptz
    returning name
  `;
  if (!claimed[0]) return;
  let failed = false;
  try {
    await work[name]();
  } catch (error) {
    failed = true;
    console.error("[jobs]", name, error instanceof Error ? error.name : "error");
  }
  await sql`update scheduled_jobs set finished_at = now(), failed = ${failed} where name = ${name}`;
  if (!failed && !announced) {
    announced = true;
    console.log("[jobs] timers are running");
  }
}

/** Called once a minute. Jobs do not wait for each other; one that is still busy is skipped. */
export async function runDueJobs(now = new Date()) {
  await Promise.all(JOBS.map(async (job) => {
    const started = running.get(job.name);
    if (started && now.getTime() - started < LIMIT_MS) return;
    const mark = now.getTime();
    running.set(job.name, mark);
    try {
      await runJob(job.name, dueSince(job, now), now);
    } catch (error) {
      console.error("[jobs]", job.name, "database", error instanceof Error ? error.name : "error");
    } finally {
      if (running.get(job.name) === mark) running.delete(job.name);
    }
  }));
}
