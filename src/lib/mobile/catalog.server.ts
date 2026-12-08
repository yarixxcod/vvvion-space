import { getSql } from "@/lib/db";
import { readWalletBalance } from "@/lib/pay/topup.server";
import { readPublicModels, readImageModels } from "@/lib/social/admin";
import { readUsagePolicy } from "@/lib/social/limits";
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
    { id: "bank", title: "Банк", native: true, web: "/c/bank" },
    { id: "disk", title: "Диск", native: true, web: "/disk" },
    { id: "play", title: "Развлечения", native: true, web: "/c/play" },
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
  const [publicIdentity, premium, policy, balance] = await Promise.all([
    sql<{ handle: string | null; chat_today: number; boost: number }>`
      select (select handle from user_handles where user_id = ${actor.id}) as handle,
        (select count(*)::int from chat_attempts where user_id = ${actor.id} and ok = true
          and created_at > now() - interval '24 hours') as chat_today,
        (select coalesce(sum(extra_requests), 0)::int from limit_boosts where user_id = ${actor.id}
          and expires_at > now()) as boost`,
    readPremium(actor.id),
    readUsagePolicy(),
    readWalletBalance(actor.id),
  ]);
  const row = publicIdentity[0];
  return {
    user: { id: actor.id, name: actor.name || "", handle: row?.handle ?? null, avatar: actor.image ?? null },
    vubli: { balance: balance },
    limits: { chatToday: Number(row?.chat_today ?? 0), chatLimit: policy.dailyRequests == null ? null : policy.dailyRequests * (premium.active ? 2 : 1) + Number(row?.boost ?? 0), guestLeft: null },
    premium: { active: premium.active, until: premium.until },
  };
}
