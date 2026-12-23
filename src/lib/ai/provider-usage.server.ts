import { waitUntil } from "@vercel/functions";
import { getSql } from "@/lib/db";
import { observeProviderUsage } from "./provider-usage-observer";
import { headerLatencyBuckets, providerErrorCode } from "./provider-usage";
import { configuredProviderPrices, reportedProviderCost } from "./provider-pricing";
import type { Usage } from "./types";

export type ProviderUsageTag = {
  model: string;
  id: string;
  slot: number;
  host: string;
  upstream: string;
  source: string;
};
const tags = new WeakMap<Headers, ProviderUsageTag>();
export function tagProvider(headers: Headers, tag: ProviderUsageTag) {
  tags.set(headers, tag);
}

let analyticsPending = 0;
const maxPendingAnalytics = 32;
const prices = configuredProviderPrices(process.env.CHAT_PROVIDER_PRICES_JSON);
function scheduleAnalytics(write: () => Promise<void>) {
  // Do not let an unhealthy analytics DB bottleneck live responses or queue endlessly.
  if (analyticsPending >= maxPendingAnalytics) return;
  analyticsPending++;
  const pending = write().catch(() => {
    /* Analytics failure must not interrupt an answer. */
  }).finally(() => { analyticsPending--; });
  try { waitUntil(pending); } catch { /* self-hosted runtimes lack a request context */ }
}

async function recordAttempt(tag: ProviderUsageTag, bucket: string, ok: boolean, elapsed: number, receivedHeaders: boolean, code: string | null) {
  const sql = await getSql();
  const under = headerLatencyBuckets.map((max) => ok && receivedHeaders && elapsed <= max ? 1 : 0);
  const failedUnder = headerLatencyBuckets.map((max) => !ok && elapsed <= max ? 1 : 0);
  await sql`insert into provider_usage_hourly (bucket,model_name,provider_id,slot,provider_host,upstream_model,source,requests,accepted,errors,elapsed_ms,headers_le_250,headers_le_1000,headers_le_3000,headers_le_10000,headers_le_30000,headers_measured,failure_le_250,failure_le_1000,failure_le_3000,failure_le_10000,failure_le_30000,failure_measured,error_counts)
    values (${bucket},${tag.model},${tag.id},${tag.slot},${tag.host},${tag.upstream},${tag.source},1,${ok ? 1 : 0},${ok ? 0 : 1},${elapsed},${under[0]},${under[1]},${under[2]},${under[3]},${under[4]},${ok && receivedHeaders ? 1 : 0},${failedUnder[0]},${failedUnder[1]},${failedUnder[2]},${failedUnder[3]},${failedUnder[4]},${ok ? 0 : 1},${JSON.stringify(code ? { [code]: 1 } : {})}::jsonb)
    on conflict (bucket,model_name,provider_id,provider_host,upstream_model,source)
    do update set requests=provider_usage_hourly.requests+1,accepted=provider_usage_hourly.accepted+excluded.accepted,
      errors=provider_usage_hourly.errors+excluded.errors,elapsed_ms=provider_usage_hourly.elapsed_ms+excluded.elapsed_ms,slot=excluded.slot,
      headers_le_250=provider_usage_hourly.headers_le_250+excluded.headers_le_250,
      headers_le_1000=provider_usage_hourly.headers_le_1000+excluded.headers_le_1000,
      headers_le_3000=provider_usage_hourly.headers_le_3000+excluded.headers_le_3000,
      headers_le_10000=provider_usage_hourly.headers_le_10000+excluded.headers_le_10000,
      headers_le_30000=provider_usage_hourly.headers_le_30000+excluded.headers_le_30000,
      headers_measured=provider_usage_hourly.headers_measured+excluded.headers_measured,
      failure_le_250=provider_usage_hourly.failure_le_250+excluded.failure_le_250,
      failure_le_1000=provider_usage_hourly.failure_le_1000+excluded.failure_le_1000,
      failure_le_3000=provider_usage_hourly.failure_le_3000+excluded.failure_le_3000,
      failure_le_10000=provider_usage_hourly.failure_le_10000+excluded.failure_le_10000,
      failure_le_30000=provider_usage_hourly.failure_le_30000+excluded.failure_le_30000,
      failure_measured=provider_usage_hourly.failure_measured+excluded.failure_measured,
      error_counts=case when ${code}::text is null then provider_usage_hourly.error_counts
        else jsonb_set(provider_usage_hourly.error_counts,array[${code}::text],
          to_jsonb(coalesce((provider_usage_hourly.error_counts->>${code}::text)::bigint,0)+1)) end`;
}

async function recordUsage(tag: ProviderUsageTag, bucket: string, usage: Usage, generationRate?: number) {
  const sql = await getSql();
  const cost = reportedProviderCost(prices, tag.id, tag.upstream, usage);
  await sql`insert into provider_usage_hourly (bucket,model_name,provider_id,slot,provider_host,upstream_model,source,reported_usage,prompt_tokens,completion_tokens,cache_reported,cached_prompt_tokens,priced_usage,estimated_cost_usd,generation_samples,generation_rate_sum)
    values (${bucket},${tag.model},${tag.id},${tag.slot},${tag.host},${tag.upstream},${tag.source},1,${usage.prompt_tokens ?? 0},${usage.completion_tokens ?? 0},${usage.cached_tokens == null ? 0 : 1},${usage.cached_tokens ?? 0},${cost == null ? 0 : 1},${cost?.toFixed(12) ?? "0"},${generationRate == null ? 0 : 1},${generationRate ?? 0})
    on conflict (bucket,model_name,provider_id,provider_host,upstream_model,source)
    do update set reported_usage=provider_usage_hourly.reported_usage+1,
      prompt_tokens=provider_usage_hourly.prompt_tokens+excluded.prompt_tokens,
      completion_tokens=provider_usage_hourly.completion_tokens+excluded.completion_tokens,
      cache_reported=provider_usage_hourly.cache_reported+excluded.cache_reported,
      cached_prompt_tokens=provider_usage_hourly.cached_prompt_tokens+excluded.cached_prompt_tokens,
      priced_usage=provider_usage_hourly.priced_usage+excluded.priced_usage,
      estimated_cost_usd=provider_usage_hourly.estimated_cost_usd+excluded.estimated_cost_usd,
      generation_samples=provider_usage_hourly.generation_samples+excluded.generation_samples,
      generation_rate_sum=provider_usage_hourly.generation_rate_sum+excluded.generation_rate_sum`;
}

async function recordStreamError(tag: ProviderUsageTag, bucket: string, code: string) {
  const sql = await getSql();
  await sql`insert into provider_usage_hourly (bucket,model_name,provider_id,slot,provider_host,upstream_model,source,errors,error_counts)
    values (${bucket},${tag.model},${tag.id},${tag.slot},${tag.host},${tag.upstream},${tag.source},1,${JSON.stringify({ [code]: 1 })}::jsonb)
    on conflict (bucket,model_name,provider_id,provider_host,upstream_model,source)
    do update set errors=provider_usage_hourly.errors+1,
      error_counts=jsonb_set(provider_usage_hourly.error_counts,array[${code}::text],
        to_jsonb(coalesce((provider_usage_hourly.error_counts->>${code}::text)::bigint,0)+1))`;
}

/** Count each actual HTTP attempt, including parameter retries; HTTP 2xx does
 * not guarantee complete answers. Capture only provider-reported counters. */
export async function measuredProviderFetch(headers: Headers, send: () => Promise<Response>): Promise<Response> {
  const tag = tags.get(headers);
  if (!tag) return send(); // User-owned custom endpoints are outside the shared catalog.
  const started = Date.now();
  const bucket = new Date(Math.floor(started / 3_600_000) * 3_600_000).toISOString();
  let seen: Response | undefined;
  let code: string | null = null;
  let cancelled = false;
  try {
    seen = await send();
    if (!seen.ok) code = providerErrorCode(seen.status);
    return observeProviderUsage(seen,
      (usage, rate) => scheduleAnalytics(() => recordUsage(tag, bucket, usage, rate)),
      undefined,
      (failure) => scheduleAnalytics(() => recordStreamError(tag, bucket, failure)),
    );
  } catch (error) {
    // A person who stopped the reply or closed the page is not a provider error.
    cancelled = error instanceof Error && error.name === "AbortError";
    code = providerErrorCode(undefined, error);
    throw error;
  } finally {
    const elapsed = Math.max(0, Math.min(300_000, Date.now() - started));
    if (!cancelled) scheduleAnalytics(() => recordAttempt(tag, bucket, seen?.ok === true, elapsed, seen != null, code));
  }
}
