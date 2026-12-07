import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { z } from "zod";

export const getAssistantName = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((value: unknown) => z.string().min(1).max(128).parse(value))
  .handler(async ({ data, context }) => {
    const { setResponseHeader } = await import("@tanstack/react-start/server");
    const { readAssistantName } = await import("./assistant-name.server");
    setResponseHeader("Cache-Control", "private, no-store");
    return readAssistantName(context.userId, data);
  });

const update = z.object({ account: z.string().min(1).max(128), name: z.string().max(256) });
export const saveAssistantName = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((value: unknown) => update.parse(value))
  .handler(async ({ data, context }) => {
    const { setResponseHeader } = await import("@tanstack/react-start/server");
    const { writeAssistantName } = await import("./assistant-name.server");
    setResponseHeader("Cache-Control", "private, no-store");
    return writeAssistantName(context.userId, data.account, data.name);
  });
