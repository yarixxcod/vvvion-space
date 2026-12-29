import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { assertActive } from "@/lib/social/access";
import type { PetAnswer } from "./pet.server";

const ACTIONS = new Set(["feed", "stroke", "treat", "name", "remind"]);
export function petAction(value: unknown): Record<string, unknown> & { action: string } {
  const raw = (value ?? {}) as Record<string, unknown>;
  if (typeof raw.action !== "string" || !ACTIONS.has(raw.action)) throw new Error("Действие не найдено");
  return { action: raw.action, food: typeof raw.food === "string" ? raw.food.slice(0, 24) : "", name: typeof raw.name === "string" ? raw.name.slice(0, 64) : "", on: raw.on === true };
}
export const getPet = createServerFn({ method: "GET" }).middleware([authMiddleware]).handler(async ({ context }): Promise<PetAnswer> => {
  await assertActive(context.userId);
  return (await import("./pet.server")).petState(context.userId);
});
export const actPet = createServerFn({ method: "POST" }).middleware([authMiddleware])
  .validator((value: { action: string; food?: string; name?: string; on?: boolean }) => petAction(value))
  .handler(async ({ context, data }): Promise<PetAnswer> => {
    await assertActive(context.userId);
    return (await import("./pet.server")).petAct(context.userId, data);
  });
