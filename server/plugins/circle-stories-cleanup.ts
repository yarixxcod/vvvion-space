import { definePlugin } from "nitro";

export default definePlugin(() => {
  if (!process.env.DATABASE_URL) return;
  let busy = false;
  const sweep = () => {
    if (busy) return;
    busy = true;
    void import("../../src/lib/social/circle-stories.server")
      .then(({ purgeExpiredCircleStories }) => purgeExpiredCircleStories())
      .catch(() => console.warn("[circle stories] cleanup postponed"))
      .finally(() => {
        busy = false;
      });
  };
  setInterval(() => void import("../../src/lib/calls/calls.server").then(({ purgeCalls }) => purgeCalls()).catch(() => undefined), 3_600_000).unref();
  setTimeout(sweep, 5000).unref();
  setInterval(sweep, 60_000).unref();
});
