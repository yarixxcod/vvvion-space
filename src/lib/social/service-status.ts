import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { RELEASE } from "@/lib/release";
import type { StatusReport } from "./status-core";

export const getServiceStatus = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<StatusReport> => {
    const { readStatus } = await import("./service-status.server");
    return { version: RELEASE, ...await readStatus(context.userId) };
  });
