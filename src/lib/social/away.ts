import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { assertActive } from "@/lib/social/access";
import { awayMonths, type Away } from "./away-core";

export const getAway = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<Away> => (await import("./away.server")).readAway(context.userId));

export const setAway = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => awayMonths(input && typeof input === "object" ? (input as { months?: unknown }).months : undefined))
  .handler(async ({ context, data }): Promise<Away> => { await assertActive(context.userId); return (await import("./away.server")).saveAway(context.userId, data); });
