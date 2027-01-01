import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql, withTransaction } from "@/lib/db";
import { assertActive } from "@/lib/social/access";
import { isRunGame } from "@/lib/games/run";
import type { ArenaView, RunResult } from "./arena.server";

export type { ArenaView, Leader, Reward, RunResult } from "./arena.server";

export const getArena = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<ArenaView> => {
    await assertActive(context.userId);
    await (await import("./hidden.server")).openDay();
    return (await import("./arena.server")).readArena(await getSql(), context.userId);
  });

export const openRun = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const raw = (input ?? {}) as { game?: unknown; daily?: unknown };
    if (raw.daily === true) return { daily: true };
    if (!isRunGame(raw.game)) throw new Error("Игра не найдена");
    return { daily: false, game: raw.game };
  })
  .handler(async ({ context, data }) => {
    await assertActive(context.userId);
    const { startRun } = await import("./arena.server");
    await (await import("./hidden.server")).assertRunOpen(context.userId, data);
    return withTransaction((sql) => startRun(sql, context.userId, data));
  });

export const closeRun = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const raw = (input ?? {}) as { id?: unknown; log?: unknown };
    if (typeof raw.id !== "string" || !/^[0-9a-f-]{36}$/.test(raw.id)) throw new Error("Раунд не найден");
    if (typeof raw.log !== "string" || raw.log.length > 40_000 || !/^[a-z0-9]*$/.test(raw.log)) throw new Error("Раунд не прошёл проверку");
    return { id: raw.id, log: raw.log };
  })
  .handler(async ({ context, data }): Promise<RunResult> => {
    await assertActive(context.userId);
    const { finishRun } = await import("./arena.server");
    return withTransaction((sql) => finishRun(sql, context.userId, data.id, data.log));
  });

export const takeLeaguePrize = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<ArenaView> => {
    await assertActive(context.userId);
    const { claimLeague } = await import("./arena.server");
    return withTransaction((sql) => claimLeague(sql, context.userId));
  });
