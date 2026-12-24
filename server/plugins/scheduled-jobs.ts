import { definePlugin } from "nitro";

// On only where VVVION_SCHEDULER=1. Copies of the site made from the admin panel do not get this
// variable, so two servers never renew subscriptions or send reminders side by side.
export default definePlugin(() => {
  if (process.env.VVVION_SCHEDULER !== "1" || process.env.VERCEL || !process.env.DATABASE_URL) return;
  const tick = () => {
    void import("../../src/lib/jobs/run.server")
      .then(({ runDueJobs }) => runDueJobs())
      .catch(() => console.warn("[jobs] postponed"));
  };
  setTimeout(tick, 20_000).unref();
  setInterval(tick, 60_000).unref();
});
