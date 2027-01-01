/** Once a day. A step that fails never cancels the ones after it. */
export async function runDailyJobs(signal?: AbortSignal) {
  const failed: string[] = [];
  const step = async (name: string, run: () => Promise<unknown>) => {
    try {
      await run();
    } catch (error) {
      failed.push(name);
      console.error("[daily]", name, error instanceof Error ? error.name : "error");
    }
  };
  await step("subscriptions", () => import("@/lib/social/push.server").then((mod) => mod.runSubscriptionReminders()));
  await step("backup log", () => import("@/lib/backup/jobs.server").then((mod) => mod.withDb((db) => mod.pruneBackup(db))));
  await step("tips", () => import("@/lib/social/tips.server").then((mod) => mod.refreshTipsIfDue()));
  await step("agent tasks", () => import("@/lib/ai/tasks/run.server").then((mod) => mod.pruneTasks()));
  await step("forge runs", () => import("@/lib/social/forge-runs.server").then((mod) => mod.pruneForgeRuns()));
  await step("calendar", () => import("@/lib/calendar/http.server").then((mod) => mod.runCalendarReminders()));
  await step("away", () => import("@/lib/social/away.server").then((mod) => mod.runAway()));
  if (process.env.TELEGRAM_DIGEST_ENABLED === "1") {
    await step("digest", () => import("@/lib/social/telegram-digest.server").then((mod) => mod.runTelegramDigest(new Date(), signal)));
  }
  if (failed.length) throw new Error(`daily: ${failed.join(", ")}`);
}
