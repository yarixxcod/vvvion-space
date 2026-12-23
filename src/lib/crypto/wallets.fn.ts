import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { assertActive } from "@/lib/social/access";
import { readAddress } from "./address";
import type { CryptoDesk } from "./wallets.server";

export type { CryptoDesk, WatchedWallet } from "./wallets.server";

export const getCryptoDesk = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<CryptoDesk> => {
    await assertActive(context.userId);
    return (await import("./wallets.server")).readDesk(context.userId);
  });

export const watchWallet = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const raw = (input ?? {}) as { address?: unknown; label?: unknown };
    const found = typeof raw.address === "string" && raw.address.length < 200 ? readAddress(raw.address) : null;
    if (!found) throw new Error("Это не похоже на адрес TON, Ethereum или Bitcoin");
    return { ...found, label: typeof raw.label === "string" ? raw.label.replace(/\s+/g, " ").trim().slice(0, 30) : "" };
  })
  .handler(async ({ context, data }): Promise<CryptoDesk> => {
    await assertActive(context.userId);
    return (await import("./wallets.server")).addWallet(context.userId, data);
  });

export const unwatchWallet = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (typeof input !== "string" || !/^[0-9a-f-]{36}$/.test(input)) throw new Error("Кошелёк не найден");
    return input;
  })
  .handler(async ({ context, data }): Promise<CryptoDesk> => {
    await assertActive(context.userId);
    return (await import("./wallets.server")).dropWallet(context.userId, data);
  });
