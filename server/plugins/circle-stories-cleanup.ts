import { definePlugin } from "nitro";

export default definePlugin(() => {
  if (process.env.VERCEL || !process.env.DATABASE_URL) return;
  let busy = false;
  const timer = setInterval(() => {
    if (busy) return;
    busy = true;
    void import("../../src/lib/social/circle-stories.server")
      .then(({ purgeExpiredCircleStories }) => purgeExpiredCircleStories())
      .catch(() => console.warn("[circle stories] cleanup postponed"))
      .finally(() => {
        busy = false;
      });
  }, 5 * 60_000);
  timer.unref();
});
