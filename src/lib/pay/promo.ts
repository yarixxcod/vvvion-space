import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { assertActive, assertAdmin } from "@/lib/social/access";
import { promoCode, PROMO_LIMIT, type PromoKind } from "./promo-core";
import type { AdminPromo, PromoDraft, Redeemed, WaitingPromo } from "./promo.server";

export type { AdminPromo, Redeemed, WaitingPromo };

export const redeemPromo = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((value: unknown) => {
    if (typeof value !== "string" || !value.trim() || value.length > 200) throw new Error("Введите код");
    return value;
  })
  .handler(async ({ context, data }): Promise<Redeemed> => {
    await assertActive(context.userId);
    const { redeemCode } = await import("./promo.server");
    return redeemCode(context.userId, data);
  });

export const getWaitingPromo = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<WaitingPromo | null> => {
    const { waitingPromo } = await import("./promo.server");
    return waitingPromo(context.userId);
  });

const whole = (value: unknown, least: number, most: number, message: string) => {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(n) || n < least || n > most) throw new Error(message);
  return n;
};
function draftOf(value: unknown): PromoDraft {
  if (!value || typeof value !== "object") throw new Error("Некорректный промокод");
  const raw = value as Record<string, unknown>;
  const code = promoCode(raw.code);
  if (!code) throw new Error("Код: от 3 до 24 букв, цифр, дефисов или подчёркиваний");
  const kind = (["bonus", "vubli", "premium", "connect"] as const).find((item) => item === raw.kind) as PromoKind | undefined;
  if (!kind) throw new Error("Выберите, что даёт промокод");
  return {
    code, kind, amount: whole(raw.amount, 1, PROMO_LIMIT[kind], `Размер: от 1 до ${PROMO_LIMIT[kind]}`),
    title: typeof raw.title === "string" ? raw.title.replace(/\s+/g, " ").trim().slice(0, 80) : "",
    maxUses: raw.maxUses === null || raw.maxUses === "" || raw.maxUses === undefined ? null : whole(raw.maxUses, 1, 10_000_000, "Сколько раз: целое число"),
    minRub: raw.minRub === "" || raw.minRub === undefined ? 0 : whole(raw.minRub, 0, 1_000_000, "Сумма пополнения: целое число рублей"),
    endsAt: raw.endsAt === null || raw.endsAt === undefined ? null : whole(raw.endsAt, 1, 8_640_000_000_000_000, "Некорректная дата"),
    freshOnly: raw.freshOnly === true, enabled: raw.enabled !== false, fresh: raw.fresh === true,
  };
}

export const listAdminPromos = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<AdminPromo[]> => {
    await assertAdmin(context.userId);
    return (await import("./promo.server")).listPromos();
  });
export const saveAdminPromo = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(draftOf)
  .handler(async ({ context, data }): Promise<AdminPromo[]> => {
    await assertAdmin(context.userId);
    const store = await import("./promo.server");
    await store.savePromo(context.userId, data);
    return store.listPromos();
  });
export const removeAdminPromo = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((value: unknown) => { const code = promoCode(value); if (!code) throw new Error("Промокод не найден"); return code; })
  .handler(async ({ context, data }): Promise<AdminPromo[]> => {
    await assertAdmin(context.userId);
    const store = await import("./promo.server");
    await store.dropPromo(data);
    return store.listPromos();
  });
