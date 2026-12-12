import { getSql, withTransaction } from "@/lib/db";
import { AI_BOOST_REQUESTS, AI_BOOST_TOKENS } from "@/lib/social/ai-plan";

export const CHAT_BOOST_IDEMPOTENCY = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const grantId = (userId: string, idem: string) => `boost:${userId}:${idem.toLowerCase()}`;
const legacyId = (idem: string) => `boost-${idem}`;

export async function hasAiBoostPurchase(userId: string, idem: string): Promise<boolean> {
  const sql = await getSql();
  const rows = await sql`
    select id from limit_boosts where user_id = ${userId}
    and id in (${grantId(userId, idem)}, ${legacyId(idem)})
  `;
  return rows.length > 0;
}

/** Coin debit, grant and both history records either commit together, or none do.
 * Lock before checking idempotency to serialize retries against the same wallet. */
export async function grantAiBoost(userId: string, idem: string, price: number): Promise<{ id: string; replay: boolean }> {
  if (!CHAT_BOOST_IDEMPOTENCY.test(idem) || !Number.isSafeInteger(price) || price < 0 || price > 1_000_000) {
    throw new Error("Некорректный заказ лимита");
  }
  const id = grantId(userId, idem);
  return withTransaction(async sql => {
    const [wallet] = await sql`select user_id from wallets where user_id = ${userId} for update`;
    if (!wallet) throw new Error("Кошелёк недоступен");
    const [prev] = await sql<{ id: string }>`
      select id from limit_boosts where user_id = ${userId} and id in (${id}, ${legacyId(idem)})
    `;
    if (prev) return { id: prev.id, replay: true };

    const [enabled] = await sql`
      select id from usage_policy where id = 1 and (daily_requests is not null or daily_tokens is not null)
    `;
    if (!enabled) throw new Error("Дополнительный лимит сейчас недоступен");

    const [debit] = await sql<{ balance: number }>`
      update wallets set balance = balance - ${price}
      where user_id = ${userId} and balance >= ${price}
      returning balance
    `;
    if (!debit) throw new Error(`Нужно ${price} вублей`);

    await sql`
      insert into limit_boosts (id, user_id, extra_requests, extra_tokens, expires_at)
      values (${id}, ${userId}, ${AI_BOOST_REQUESTS}, ${AI_BOOST_TOKENS}, now() + interval '24 hours')
    `;
    await sql`
      insert into wallet_transfers (id, from_id, to_id, amount, note)
      values (${id}, ${userId}, null, ${price}, 'Дополнительный лимит ИИ · 24 часа')
    `;
    await sql`
      insert into wallet_ledger (id, user_id, kind, bucket, amount, balance_after, idem_key, ref_type, ref_id)
      values (${crypto.randomUUID()}, ${userId}, 'shop_boost', 'balance', ${-price},
        ${debit.balance}, ${idem.toLowerCase()}, 'sku', 'boost')
    `;
    return { id, replay: false };
  });
}
