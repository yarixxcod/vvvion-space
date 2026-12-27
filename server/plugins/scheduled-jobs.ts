import { definePlugin } from "nitro";

// On only where VVVION_SCHEDULER=1. Copies of the site made from the admin panel do not get this
// variable, so two servers never renew subscriptions or send reminders side by side.
export default definePlugin(() => {
  if (process.env.VVVION_SCHEDULER !== "1" || !process.env.DATABASE_URL) return;
  const tick = () => {
    void import("../../src/lib/jobs/run.server")
      .then(({ runDueJobs }) => runDueJobs())
      .catch(() => console.warn("[jobs] postponed"));
    // Jobs of the AI agent that a restart left halfway.
    void import("../../src/lib/ai/tasks/run.server")
      .then(({ pumpTasks }) => pumpTasks())
      .catch(() => console.warn("[agent-task] postponed"));
    void import("../../src/lib/social/forge-runs.server")
      .then(({ pumpForge }) => pumpForge())
      .catch(() => console.warn("[forge] postponed"));
  };
  setTimeout(tick, 20_000).unref();
  setInterval(tick, 60_000).unref();
});
