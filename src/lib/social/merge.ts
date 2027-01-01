import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql, withTransaction } from "@/lib/db";
import { assertActive } from "@/lib/social/access";
import { readPurse, settleStall, STALL, stallClaim, type GamePurse } from "@/lib/games/payout";
export type MergePurse = GamePurse;

export const getMergePurse = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<MergePurse> => {
    await assertActive(context.userId);
    return readPurse(await getSql(), context.userId, "stall", STALL.cap);
  });
export const claimMergePayout = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => stallClaim(input))
  .handler(async ({ context, data }): Promise<MergePurse> => {
    await (await import("@/lib/games/hidden.server")).assertGameOpen(context.userId, "stall");
    return withTransaction((sql) => settleStall(sql, context.userId, data));
  });
