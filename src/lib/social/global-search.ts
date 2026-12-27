import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { assertActive } from "@/lib/social/access";
import { getSql } from "@/lib/db";
import type { SearchAnswer } from "@/lib/search-core";
import { roomSearchInput, searchCircle, searchRoomHistory, validGlobalQuery } from "./global-search.server";

export const globalCircleSearch = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (typeof input !== "string" || input.length > 120) throw new Error("Invalid search query");
    return input.trim();
  })
  .handler(async ({ data, context }) => {
    await assertActive(context.userId);
    return searchCircle(await getSql(), context.userId, validGlobalQuery(data));
  });

export const searchCircleRoom = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(roomSearchInput)
  .handler(async ({ data, context }) => {
    await assertActive(context.userId);
    return searchRoomHistory(await getSql(), context.userId, data);
  });

/** The loupe: people, chats, files, music, posts and the rest at once. Places of VVVion are found in the browser. */
export const searchEverything = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const row = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
    if (typeof row.query !== "string" || row.query.length > 120) throw new Error("Invalid search query");
    return { query: row.query.trim(), kind: typeof row.kind === "string" ? row.kind.slice(0, 20) : "" };
  })
  .handler(async ({ data, context }): Promise<SearchAnswer> => {
    await assertActive(context.userId);
    return (await import("./search-all.server")).searchAll(context.userId, data.query, data.kind);
  });
