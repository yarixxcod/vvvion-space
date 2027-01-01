import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { withTransaction } from "@/lib/db";
import type { NovellaView } from "./novella.server";
import type { Look, Story } from "./novella";

export type { NovellaView } from "./novella.server";
const story = async () => (await import("./story-1.json")).default as unknown as Story;

export const openNovella = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<NovellaView> => {
    await (await import("@/lib/games/hidden.server")).assertGameOpen(context.userId, "novella");
    const server = await import("./novella.server");
    return withTransaction((sql) => server.openNovella(sql, context.userId));
  });
export const keepNovella = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => input as { picks?: string[]; at?: number; look?: Look; adult?: boolean })
  .handler(async ({ context, data }): Promise<NovellaView> => {
    await (await import("@/lib/games/hidden.server")).assertGameOpen(context.userId, "novella");
    const [server, text] = await Promise.all([import("./novella.server"), story()]);
    return withTransaction((sql) => server.keepNovella(sql, context.userId, text, (data ?? {}) as Record<string, unknown>));
  });
export const buyNovella = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => input as { id: string })
  .handler(async ({ context, data }): Promise<NovellaView> => {
    await (await import("@/lib/games/hidden.server")).assertGameOpen(context.userId, "novella");
    const [server, text] = await Promise.all([import("./novella.server"), story()]);
    return withTransaction((sql) => server.buyNovella(sql, context.userId, text, data?.id));
  });
