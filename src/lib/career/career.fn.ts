import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql, withTransaction } from "@/lib/db";
import { assertActive } from "@/lib/social/access";
import type { CareerLeader, CareerView } from "./career.server";

export type { CareerLeader, CareerView } from "./career.server";

export const openCareer = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<CareerView> => {
    await assertActive(context.userId);
    const { playCareer } = await import("./career.server");
    return withTransaction((sql) => playCareer(sql, context.userId, null));
  });

export const syncCareer = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => input as { batch: string; taps: number; acts: unknown[] })
  .handler(async ({ context, data }): Promise<CareerView> => {
    await assertActive(context.userId);
    const { careerAsk, playCareer } = await import("./career.server");
    const ask = careerAsk(data);
    return withTransaction((sql) => playCareer(sql, context.userId, ask));
  });

export const careerTop = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<CareerLeader[]> => {
    await assertActive(context.userId);
    return (await import("./career.server")).careerLeaders(await getSql(), context.userId);
  });
