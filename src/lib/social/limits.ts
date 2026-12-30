import { createServerFn } from "@tanstack/react-start";
import { setResponseHeader } from "@tanstack/react-start/server";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql, withTransaction, type Sql } from "@/lib/db";
import { assertActive, assertAdmin } from "@/lib/social/access";
import { isPremium } from "@/lib/social/premium";
import { FREE_DAILY_REQUESTS, FREE_DAILY_TOKENS, PREMIUM_REQUEST_MULTIPLIER, PREMIUM_TOKEN_MULTIPLIER } from "@/lib/social/ai-plan";
import type { FreeChatQuota } from "@/lib/ai/free-chat-quota";

export type UsagePolicy = {
  dailyRequests: number | null;
  dailyTokens: number | null;
};

export type LimitDecision = {
  blocked: boolean;
  message: string;
  remainingPct: number | null;
  freeQuota?: FreeChatQuota;
};

function cleanCap(value: unknown): number | null {
  if (value == null || value === "") return null;
  const n = typeof value === "number" ? value : Number(String(value).replace(/[\s\u00a0_]/g, ""));
  if (!Number.isSafeInteger(n) || n < 0) throw new Error("Лимит — целое число от нуля или пустое поле");
  return n;
}

/** A bigint column arrives as text. */
const whole = (value: number | string | null) => (value == null ? null : Number(value));

export async function readUsagePolicy(conn?: Sql): Promise<UsagePolicy> {
  const sql = conn ?? await getSql();
  const rows = await sql<{ daily_requests: number | string | null; daily_tokens: number | string | null }>`
    select daily_requests, daily_tokens from usage_policy where id = 1 limit 1
  `;
  return {
    dailyRequests: rows[0] ? whole(rows[0].daily_requests) : FREE_DAILY_REQUESTS,
    dailyTokens: rows[0] ? whole(rows[0].daily_tokens) : FREE_DAILY_TOKENS,
  };
}

type Budget = { base: number | null; extra: number; limit: number | null; used: number };
export type EffectiveChatQuota = { premium: boolean; requests: Budget; tokens: Budget };
type Usage = { requests: number; tokens: number; extra_requests: number; extra_tokens: number };

async function readCurrentQuota(userId: string, premium: boolean, sql: Sql): Promise<EffectiveChatQuota> {
  const policy = await readUsagePolicy(sql);
  const [row] = await sql<Usage>`
    with cutover as (
      select coalesce(min(created_at), now()) as started
      from ai_quota_admissions where user_id = ${userId}
    )
    select
      (select count(*) from ai_quota_admissions where user_id = ${userId}
        and created_at > now() - interval '24 hours')
      + (select count(*) from chat_attempts where user_id = ${userId} and kind = 'builtin' and ok = true
        and created_at > now() - interval '24 hours'
        and created_at < (select started from cutover)) as requests,
      (select coalesce(sum(coalesce(quota_tokens, total_tokens)), 0) from chat_attempts where user_id = ${userId}
        and kind = 'builtin' and ok = true and created_at > now() - interval '24 hours') as tokens,
      (select coalesce(sum(extra_requests), 0) from limit_boosts
        where user_id = ${userId} and expires_at > now()) as extra_requests,
      (select coalesce(sum(extra_tokens), 0) from limit_boosts
        where user_id = ${userId} and expires_at > now()) as extra_tokens
  `;
  const budget = (cap: number | null, multiplier: number, extra: number, used: number): Budget => {
    const base = cap == null ? null : cap * (premium ? multiplier : 1);
    return { base, extra, limit: base == null ? null : base + extra, used };
  };
  return {
    premium,
    requests: budget(policy.dailyRequests, PREMIUM_REQUEST_MULTIPLIER, Number(row?.extra_requests ?? 0), Number(row?.requests ?? 0)),
    tokens: budget(policy.dailyTokens, PREMIUM_TOKEN_MULTIPLIER, Number(row?.extra_tokens ?? 0), Number(row?.tokens ?? 0)),
  };
}

export async function readEffectiveChatQuota(userId: string): Promise<EffectiveChatQuota> {
  return readCurrentQuota(userId, await isPremium(userId), await getSql());
}

export type ChatUsage = EffectiveChatQuota & {
  /** When the oldest spending leaves the 24-hour window, and when the bought pack ends; ms. */
  freesAt: number | null;
  boostUntil: number | null;
};

/** The limits with the times for the ring beside the question. */
export async function readChatUsage(userId: string): Promise<ChatUsage> {
  const sql = await getSql();
  const [quota, [row]] = await Promise.all([
    readEffectiveChatQuota(userId),
    sql<{ frees: number | null; boost: number | null }>`
      select
        (select ceil(extract(epoch from min(at) + interval '24 hours') * 1000)::float8 from (
          select min(created_at) as at from ai_quota_admissions where user_id = ${userId} and created_at > now() - interval '24 hours'
          union all
          select min(created_at) from chat_attempts where user_id = ${userId} and kind = 'builtin' and ok = true and created_at > now() - interval '24 hours'
        ) spent) as frees,
        (select ceil(extract(epoch from max(expires_at)) * 1000)::float8 from limit_boosts where user_id = ${userId} and expires_at > now()) as boost
    `,
  ]);
  return { ...quota, freesAt: row?.frees ?? null, boostUntil: row?.boost ?? null };
}

/** First instant both rolling limits allow another request, including expiring boosts. */
export async function nextFreeChatReset(userId: string, baseRequests: number | null, tokenCap: number | null, conn?: Sql): Promise<number | null> {
  const sql = conn ?? await getSql();
  const [row] = await sql<{ reset_ms: number | null }>`
    with caps as (select ${baseRequests}::numeric as requests, ${tokenCap}::numeric as tokens),
    cutover as (
      select coalesce(min(created_at), now()) as started
      from ai_quota_admissions where user_id = ${userId}
    ), attempts as (
      select created_at + interval '24 hours' as expires, coalesce(quota_tokens, total_tokens)::numeric as tokens,
        case when created_at < (select started from cutover) then 1 else 0 end::numeric as requests
      from chat_attempts where user_id = ${userId} and kind = 'builtin' and ok = true
        and created_at > now() - interval '24 hours'
      union all
      select created_at + interval '24 hours', 0, 1
      from ai_quota_admissions where user_id = ${userId} and created_at > now() - interval '24 hours'
    ), boosts as (
      select expires_at as expires, extra_requests::numeric as extra, extra_tokens::numeric as extra_tokens
      from limit_boosts where user_id = ${userId} and expires_at > now()
    ), usage as (
      select coalesce(sum(requests), 0) as requests, coalesce(sum(tokens), 0) as tokens,
             (select coalesce(sum(extra), 0) from boosts) as extra,
             (select coalesce(sum(extra_tokens), 0) from boosts) as extra_tokens from attempts
    ), events as (
      select expires, requests, tokens, 0::numeric as extra, 0::numeric as extra_tokens from attempts
      union all select expires, 0, 0, extra, extra_tokens from boosts
    ), totals as (
      select expires, sum(sum(requests)) over (order by expires) as requests,
             sum(sum(tokens)) over (order by expires) as tokens,
             sum(sum(extra)) over (order by expires) as extra,
             sum(sum(extra_tokens)) over (order by expires) as extra_tokens
      from events group by expires
    )
    select ceil(extract(epoch from min(totals.expires)) * 1000)::float8 as reset_ms
    from totals cross join caps cross join usage
    where (caps.requests is null or usage.requests - totals.requests < caps.requests + usage.extra - totals.extra)
      and (caps.tokens is null or usage.tokens - totals.tokens < caps.tokens + usage.extra_tokens - totals.extra_tokens)
  `;
  return row?.reset_ms ?? null;
}

/** Admission counts one built-in AI turn, not each retry at a provider.
 * Token allowance uses the reported tokens that have already been settled. */
export async function enforceDailyLimit(userId: string): Promise<LimitDecision> {
  const premium = await isPremium(userId);
  return withTransaction(async sql => {
    // Guard this account across API workers before reading and adding a slot.
    await sql`select id from "user" where id = ${userId} for no key update`;
    const { requests, tokens } = await readCurrentQuota(userId, premium, sql);
    if ([requests, tokens].some(b => b.limit != null && b.used >= b.limit)) {
      const resetAt = await nextFreeChatReset(userId, requests.base, tokens.base, sql);
      return {
        blocked: true,
        message: premium
          ? "Лимит Premium исчерпан. Можно докупить лимит за вубли или дождаться обновления."
          : "Лимит ИИ исчерпан. Лимит можно пополнить за вубли или увеличить с Premium.",
        remainingPct: 0,
        freeQuota: { resetAt, ...(premium ? { plan: "premium" as const } : {}) },
      };
    }
    await sql`insert into ai_quota_admissions (id, user_id) values (${crypto.randomUUID()}, ${userId})`;
    // Remove only old data, in bounded batches. Randomized sampling avoids a
    // second write on every turn and also covers installations without cron.
    if (Math.random() < 0.02) await sql`
      delete from ai_quota_admissions where id in (
        select id from ai_quota_admissions where created_at < now() - interval '25 hours'
        order by created_at limit 200
      )
    `;
    const percents = [requests, tokens].flatMap((b, i) => b.limit && b.limit > 0
      ? [Math.round((b.limit - b.used - (i === 0 ? 1 : 0)) * 100 / b.limit)]
      : []);
    return { blocked: false, message: "", remainingPct: percents.length ? Math.max(0, Math.min(...percents)) : null };
  });
}

export const getMyChatQuota = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<ChatUsage> => {
    setResponseHeader("Cache-Control", "private, no-store");
    await assertActive(context.userId);
    return readChatUsage(context.userId);
  });

export const getUsagePolicy = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<UsagePolicy> => {
    await assertAdmin(context.userId);
    return readUsagePolicy();
  });

export const saveUsagePolicy = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const raw = input && typeof input === "object" ? (input as { dailyRequests?: unknown; dailyTokens?: unknown }) : {};
    return {
      dailyRequests: cleanCap(raw.dailyRequests),
      dailyTokens: cleanCap(raw.dailyTokens),
    };
  })
  .handler(async ({ context, data }): Promise<UsagePolicy> => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    await sql`
      insert into usage_policy (id, daily_requests, daily_tokens)
      values (1, ${data.dailyRequests}, ${data.dailyTokens})
      on conflict (id) do update
        set daily_requests = excluded.daily_requests,
            daily_tokens = excluded.daily_tokens
    `;
    return data;
  });
