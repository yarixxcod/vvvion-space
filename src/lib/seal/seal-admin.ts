import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { assertAdmin } from "@/lib/social/access";

export const readSeal = createServerFn({ method: "GET" }).middleware([authMiddleware]).handler(async ({ context }) => {
  await assertAdmin(context.userId);
  return (await import("./seal-work.server")).sealState();
});
export const runSeal = createServerFn({ method: "POST" }).middleware([authMiddleware])
  .validator((value: unknown) => { const tail = (value as { tail?: unknown } | null)?.tail; return { tail: typeof tail === "string" ? tail.slice(0, 80) : "" }; })
  .handler(async ({ context, data }) => {
    await assertAdmin(context.userId);
    const work = await import("./seal-work.server");
    await work.startSeal(data.tail);
    return work.sealState();
  });
