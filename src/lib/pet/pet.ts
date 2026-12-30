import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { assertActive } from "@/lib/social/access";
import type { LookJob, LookShelf } from "./look.server";
import type { PetAnswer } from "./pet.server";

const ACTIONS = new Set(["feed", "stroke", "treat", "name", "remind", "look-wear", "look-drop"]);
export function petAction(value: unknown): Record<string, unknown> & { action: string } {
  const raw = (value ?? {}) as Record<string, unknown>;
  if (typeof raw.action !== "string" || !ACTIONS.has(raw.action)) throw new Error("Действие не найдено");
  return { action: raw.action, food: typeof raw.food === "string" ? raw.food.slice(0, 24) : "", name: typeof raw.name === "string" ? raw.name.slice(0, 64) : "", on: raw.on === true, id: typeof raw.id === "string" ? raw.id.slice(0, 40) : "" };
}
export const getPet = createServerFn({ method: "GET" }).middleware([authMiddleware]).handler(async ({ context }): Promise<PetAnswer> => {
  await assertActive(context.userId);
  return (await import("./pet.server")).petState(context.userId);
});
export const actPet = createServerFn({ method: "POST" }).middleware([authMiddleware])
  .validator((value: { action: string; food?: string; name?: string; on?: boolean; id?: string }) => petAction(value))
  .handler(async ({ context, data }): Promise<PetAnswer> => {
    await assertActive(context.userId);
    return (await import("./pet.server")).petAct(context.userId, data);
  });
/** A drawing of a new look: it is started here and then asked about until it is ready. */
export const drawPetLook = createServerFn({ method: "POST" }).middleware([authMiddleware])
  .validator((value: { text?: string; image?: string }) => ({ text: typeof value?.text === "string" ? value.text.slice(0, 2_000) : "", image: typeof value?.image === "string" ? value.image.slice(0, 1_800_000) : "" }))
  .handler(async ({ context, data }): Promise<LookJob> => {
    await assertActive(context.userId);
    return (await import("./look.server")).drawLook(context.userId, data.text, data.image);
  });
export const getPetLook = createServerFn({ method: "GET" }).middleware([authMiddleware]).validator((id: string) => String(id).slice(0, 40)).handler(async ({ context, data }): Promise<LookJob> => {
  await assertActive(context.userId);
  return (await import("./look.server")).lookJob(context.userId, data);
});
export const getPetLooks = createServerFn({ method: "GET" }).middleware([authMiddleware]).handler(async ({ context }): Promise<LookShelf> => {
  await assertActive(context.userId);
  return (await import("./look.server")).lookShelf(context.userId);
});
