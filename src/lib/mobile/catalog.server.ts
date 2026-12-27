import { getSql } from "@/lib/db";
import { readWalletBalance } from "@/lib/pay/topup.server";
import { readPublicModels, readImageModels } from "@/lib/social/admin";
import { readEffectiveChatQuota } from "@/lib/social/limits";
import { readPremium } from "@/lib/social/premium";
import { peekBenchContext } from "@/lib/ai/bench.server";
import type { MobileActor } from "./http.server";

export const mobileConfig = {
  api: "mobile/1",
  minAppVersion: 1,
  shell: { native: true, handshake: "mobile/1" },
  tabs: [
    { id: "chat", title: "Чат", native: true, web: "/c/messages" },
    { id: "feed", title: "Лента", native: true, web: "/c/feed" },
    { id: "services", title: "Сервисы", native: true, web: "/c/services" },
    { id: "apps", title: "Приложения", native: true, web: "/c/apps" },
    { id: "shop", title: "Магазин", native: true, web: "/c/shop" },
    { id: "bank", title: "Кошелёк", native: true, web: "/c/bank" },
    { id: "disk", title: "Хранилище", native: true, web: "/disk" },
    { id: "play", title: "Досуг", native: true, web: "/c/play" },
  ],
  features: { chatStream: true, feedCursor: true, sync: true, push: false },
  updatedAt: "2026-12-08T00:00:00.000Z",
} as const;

export async function loadMobileModels() {
  const [chats, images] = await Promise.all([readPublicModels(), readImageModels()]);
  return {
    models: [
      ...chats.map(row => {
        const tokens = peekBenchContext(row.name);
        return { id: row.name, displayName: row.displayName, type: "chat", contextKb: tokens ? tokens / 1024 : null, premium: row.premiumOnly };
      }),
      ...images.map(row => ({ id: row.name, displayName: row.displayName, type: "image", contextKb: null, premium: false })),
    ],
    default: chats.find(row => !row.premiumOnly)?.name ?? chats[0]?.name ?? null,
  };
}

export async function loadMobileMe(actor: MobileActor) {
  const sql = await getSql();
  const [publicIdentity, premium, quota, balance] = await Promise.all([
    sql<{ handle: string | null }>`select handle from user_handles where user_id = ${actor.id}`,
    readPremium(actor.id),
    readEffectiveChatQuota(actor.id),
    readWalletBalance(actor.id),
  ]);
  const row = publicIdentity[0];
  return {
    user: { id: actor.id, name: actor.name || "", handle: row?.handle ?? null, avatar: actor.image ?? null },
    vubli: { balance: balance },
    limits: { chatToday: quota.requests.used, chatLimit: quota.requests.limit, tokenToday: quota.tokens.used, tokenLimit: quota.tokens.limit, guestLeft: null },
    premium: { active: premium.active, until: premium.until },
  };
}
