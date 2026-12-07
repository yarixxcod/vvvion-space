import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { assertActive } from "@/lib/social/access";
import { getSql } from "@/lib/db";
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
