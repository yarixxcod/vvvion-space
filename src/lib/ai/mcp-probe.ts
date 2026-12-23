import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { z } from "zod";
import type { AccountMcpChange } from "./mcp";

const identity = { id: z.uuid(), revision: z.number().int().positive().max(2_147_483_647) };
const input = z.discriminatedUnion("action", [
  z.object({ action: z.literal("add"), endpoint: z.string().max(300), label: z.string().max(40), token: z.string().max(2048).optional() }),
  z.object({ action: z.literal("update"), ...identity, enabled: z.boolean(), mode: z.enum(["auto", "always"]), enabledTools: z.array(z.string().min(1).max(80)).max(32) }),
  z.object({ action: z.literal("refresh"), ...identity, token: z.string().max(2048).optional(), removeToken: z.boolean().optional() }),
  z.object({ action: z.literal("remove"), ...identity }),
]);

export const getMcpSettings = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const { listAccountMcp } = await import("./mcp-settings.server");
    const { setResponseHeader } = await import("@tanstack/react-start/server");
    setResponseHeader("Cache-Control", "private, no-store");
    return listAccountMcp(context.userId);
  });

export const getMcpGallery = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async () => (await import("./mcp-gallery.server")).readMcpGallery());

export const updateMcpSettings = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((data: unknown): AccountMcpChange => input.parse(data))
  .handler(async ({ data, context }) => {
    const { changeAccountMcp } = await import("./mcp-settings.server");
    const { getRequest, setResponseHeader } = await import("@tanstack/react-start/server");
    setResponseHeader("Cache-Control", "private, no-store");
    return changeAccountMcp(context.userId, data, getRequest().signal);
  });
