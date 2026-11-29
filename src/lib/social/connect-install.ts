import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { assertAdmin } from "@/lib/social/access";
import { connectPlan } from "./connect-plan";

function jobRequest(input: unknown) {
  const row = (input || {}) as { plan?: unknown; nodeId?: unknown };
  return { plan: connectPlan(row.plan), nodeId: typeof row.nodeId === "string" ? row.nodeId : "" };
}

export const probeConnectServer = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(connectPlan)
  .handler(async ({ context, data }) => {
    await assertAdmin(context.userId);
    const { probeServer } = await import("./connect-install.server");
    return probeServer(data);
  });

export const installConnectServer = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(jobRequest)
  .handler(async ({ context, data }) => {
    await assertAdmin(context.userId);
    const { installServer } = await import("./connect-install.server");
    return installServer(data.plan, data.nodeId);
  });

export const getConnectInstallationLog = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(jobRequest)
  .handler(async ({ context, data }) => {
    await assertAdmin(context.userId);
    const { installationLog } = await import("./connect-install.server");
    return installationLog(data.plan, data.nodeId);
  });

export const refreshConnectAgent = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(jobRequest)
  .handler(async ({ context, data }) => {
    await assertAdmin(context.userId);
    if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(data.nodeId))
      throw new Error("Сервер не найден");
    const { refreshAgent } = await import("./connect-install.server");
    return refreshAgent(data.plan, data.nodeId);
  });
