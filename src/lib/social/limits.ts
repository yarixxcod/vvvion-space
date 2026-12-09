import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql } from "@/lib/db";
import { assertAdmin } from "@/lib/social/access";
import { isPremium } from "@/lib/social/premium";

export type UsagePolicy = {
  dailyRequests: number | null;
  dailyTokens: number | null;
};

export type LimitDecision = {
  blocked: boolean;
  message: string;
  remainingPct: number | null;
  freeQuota?: { resetAt: number | null };
};

function cleanCap(value: unknown): number | null {
  if (value == null || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(n) || n < 0 || n > 10_000_000) throw new Error("Лимит — целое число или пустое поле");
  return n;
}

export async function readUsagePolicy(): Promise<UsagePolicy> {
  const sql = await getSql();
  const rows = await sql<{ daily_requests: number | null; daily_tokens: number | null }>`
    select daily_requests, daily_tokens from usage_policy where id = 1 limit 1
  `;
  return {
    dailyRequests: rows[0]?.daily_requests ?? null,
    dailyTokens: rows[0]?.daily_tokens ?? null,
  };
}

/** First instant both rolling limits allow another request, including expiring boosts. */
export async function nextFreeChatReset(userId: string, baseRequests: number | null, tokenCap: number | null): Promise<number | null> {
  const sql = await getSql();
  const [row] = await sql<{ reset_ms: number | null }>`
    with caps as (select ${baseRequests}::numeric as requests, ${tokenCap}::numeric as tokens),
    attempts as (
      select created_at + interval '24 hours' as expires, total_tokens::numeric as tokens
      from chat_attempts where user_id = ${userId} and ok = true
        and created_at > now() - interval '24 hours'
    ), boosts as (
      select expires_at as expires, extra_requests::numeric as extra
      from limit_boosts where user_id = ${userId} and expires_at > now()
    ), usage as (
      select count(*) as requests, coalesce(sum(tokens), 0) as tokens,
             (select coalesce(sum(extra), 0) from boosts) as extra from attempts
    ), events as (
      select expires, 1::numeric as requests, tokens, 0::numeric as extra from attempts
      union all select expires, 0, 0, extra from boosts
    ), totals as (
      select expires, sum(sum(requests)) over (order by expires) as requests,
             sum(sum(tokens)) over (order by expires) as tokens,
             sum(sum(extra)) over (order by expires) as extra
      from events group by expires
    )
    select ceil(extract(epoch from min(totals.expires)) * 1000)::float8 as reset_ms
    from totals cross join caps cross join usage
    where (caps.requests is null or usage.requests - totals.requests < caps.requests + usage.extra - totals.extra)
      and (caps.tokens is null or usage.tokens - totals.tokens < caps.tokens)
  `;
  return row?.reset_ms ?? null;
}

export async function enforceDailyLimit(userId: string): Promise<LimitDecision> {
  const policy = await readUsagePolicy();
  if (policy.dailyRequests == null && policy.dailyTokens == null) {
    return { blocked: false, message: "", remainingPct: null };
  }
  const sql = await getSql();
  const rows = await sql<{ requests: number; tokens: number }>`
    select count(*)::int as requests,
           coalesce(sum(total_tokens), 0)::int as tokens
    from chat_attempts
    where user_id = ${userId}
      and ok = true
      and created_at > now() - interval '24 hours'
  `;
  const boosts = await sql<{ extra: number }>`
    select coalesce(sum(extra_requests), 0)::int as extra
    from limit_boosts
    where user_id = ${userId}
      and expires_at > now()
  `;
  const premium = await isPremium(userId);
  const extraRequests = Number(boosts[0]?.extra ?? 0);
  const baseRequests = policy.dailyRequests == null ? null : policy.dailyRequests * (premium ? 2 : 1);
  const tokenCap = policy.dailyTokens == null ? null : policy.dailyTokens * (premium ? 2 : 1);
  const requestCap = baseRequests == null ? null : baseRequests + extraRequests;
  const usedRequests = Number(rows[0]?.requests ?? 0);
  const usedTokens = Number(rows[0]?.tokens ?? 0);
  const requestLeft = requestCap == null ? null : requestCap - usedRequests;
  const tokenLeft = tokenCap == null ? null : tokenCap - usedTokens;
  if ((requestLeft != null && requestLeft <= 0) || (tokenLeft != null && tokenLeft <= 0)) {
    return {
      blocked: true,
      message: premium
        ? "Дневной лимит подписки закончился. Новые запросы откроются через сутки."
        : "Дневной лимит закончился. С подпиской лимит вдвое выше.",
      remainingPct: 0,
      ...(!premium ? { freeQuota: { resetAt: await nextFreeChatReset(userId, baseRequests, tokenCap).catch(() => null) } } : {}),
    };
  }
  const percents: number[] = [];
  if (requestCap != null && requestCap > 0) {
    percents.push(Math.round(((requestCap - (usedRequests + 1)) / requestCap) * 100));
  }
  if (tokenCap != null && tokenCap > 0) {
    percents.push(Math.round(((tokenCap - usedTokens) / tokenCap) * 100));
  }
  const remainingPct = percents.length ? Math.max(0, Math.min(...percents)) : null;
  return { blocked: false, message: "", remainingPct };
}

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
