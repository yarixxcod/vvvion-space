import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { assertActive } from "@/lib/social/access";

function id(input: unknown): string {
  if (typeof input !== "string" || !input || input.length > 128 || /[\s"'<>]/.test(input)) throw new Error("Приглашение недоступно");
  return input;
}

export const createCircleGroupInvite = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!input || typeof input !== "object") throw new Error("Приглашение недоступно");
    const { roomId, recipientId } = input as Record<string, unknown>;
    return { roomId: id(roomId), recipientId: id(recipientId) };
  })
  .handler(async ({ data, context }) => {
    await assertActive(context.userId);
    const { issueCircleInvite } = await import("./circle-invite.server");
    return issueCircleInvite(context.userId, data.roomId, data.recipientId);
  });

export const revokeCircleGroupInvite = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(id)
  .handler(async ({ data, context }) => {
    await assertActive(context.userId);
    const { revokeCircleInvite } = await import("./circle-invite.server");
    return revokeCircleInvite(context.userId, data);
  });

export const acceptCircleGroupInvite = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (typeof input !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(input)) throw new Error("Приглашение недоступно");
    return input;
  })
  .handler(async ({ data, context }) => {
    await assertActive(context.userId);
    const { redeemCircleInvite } = await import("./circle-invite.server");
    return redeemCircleInvite(context.userId, data);
  });
