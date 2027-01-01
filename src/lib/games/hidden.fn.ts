import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { assertAdmin } from "@/lib/social/access";
import type { GameId } from "./game-ids";

export const gamesShown = createServerFn({ method: "GET" }).middleware([authMiddleware]).handler(async ({ context }): Promise<{ hidden: GameId[]; admin: boolean }> => (await import("./hidden.server")).shownFor(context.userId));
export const setGameHidden = createServerFn({ method: "POST" }).middleware([authMiddleware]).validator((input: { id: GameId; hide: boolean }) => ({ id: input?.id, hide: input?.hide === true })).handler(async ({ context, data }): Promise<GameId[]> => {
  await assertAdmin(context.userId);
  return (await import("./hidden.server")).hideGame(context.userId, data.id, data.hide);
});
