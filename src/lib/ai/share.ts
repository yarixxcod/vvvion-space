import { createServerFn } from "@tanstack/react-start";
import { asPublicChat, type SharedChat } from "@/lib/ai/share-core";
import { authMiddleware } from "@/lib/auth/middleware";

const TOKEN = /^[A-Za-z0-9_-]{16,64}$/;

export const publishChat = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(asPublicChat)
  .handler(async ({ context, data }): Promise<{ id: string }> => (await import("@/lib/ai/share-copy.server")).publishCopy(context.userId, data));

export const readSharedChat = createServerFn({ method: "GET" })
  // Public on purpose: the unguessable token is the capability. No other chats or keys are returned.
  .validator((token: unknown): string =>
    typeof token === "string" && TOKEN.test(token) ? token : "",
  )
  .handler(async ({ data }): Promise<SharedChat | null> => (data ? (await import("@/lib/ai/share-copy.server")).readCopy(data) : null));
