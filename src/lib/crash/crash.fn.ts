import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { assertAdmin } from "@/lib/social/access";
import type { CrashRow } from "./crash.server";

export const appCrashes = createServerFn({ method: "GET" }).middleware([authMiddleware]).handler(async ({ context }): Promise<CrashRow[]> => { await assertAdmin(context.userId); return (await import("./crash.server")).crashRows(); });
export const dropCrash = createServerFn({ method: "POST" }).middleware([authMiddleware]).validator((mark: string) => String(mark).slice(0, 64)).handler(async ({ context, data }): Promise<CrashRow[]> => { await assertAdmin(context.userId); const server = await import("./crash.server"); await server.clearCrash(data); return server.crashRows(); });
