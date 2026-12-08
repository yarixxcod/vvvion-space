import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { assertAdmin } from "@/lib/social/access";

export const getAdminAgentPrompt = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const { setResponseHeader } = await import("@tanstack/react-start/server");
    setResponseHeader("Cache-Control", "private, no-store");
    await assertAdmin(context.userId);
    const { readEngineeringSettings } = await import("@/lib/ai/engineering-prompt.server");
    return readEngineeringSettings();
  });

export const saveAdminAgentPrompt = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((data: { prompt: string | null; revision: string | null }) => data)
  .handler(async ({ context, data }) => {
    const { setResponseHeader } = await import("@tanstack/react-start/server");
    setResponseHeader("Cache-Control", "private, no-store");
    await assertAdmin(context.userId);
    const { engineeringInput, writeEngineeringSettings } =
      await import("@/lib/ai/engineering-prompt.server");
    return writeEngineeringSettings(engineeringInput(data));
  });
