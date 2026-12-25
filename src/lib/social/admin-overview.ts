import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";

export type AdminOverview = {
  members: number; week: number; online: number; tickets: number;
  asked: number; askedBefore: number; failed: number; made: number;
  days: { day: string; requests: number }[];
  /** The machine that runs the site; null when it cannot be measured. */
  host: { cpu: number | null; memory: number | null; disk: number | null; uptime: number };
  backupAt: string | null;
};

export const adminOverview = createServerFn({ method: "GET" }).middleware([authMiddleware])
  .handler(async ({ context }): Promise<AdminOverview> => {
    const { assertAdmin } = await import("./access");
    await assertAdmin(context.userId);
    return (await import("./admin-overview.server")).readOverview();
  });
