import { getSql, withTransaction } from "@/lib/db";
import { judgeProvider, type ProviderHours } from "./provider-care-core";

type Sql = Awaited<ReturnType<typeof getSql>>;
type Slot = { provider_id: string; model_name: string; slot: number; paused: boolean };
type Hour = { provider_id: string; model_name: string; hour: number | string; accepted: number | string; errors: Record<string, number>[] };

/** Rewrite the slots of one model without gaps; slot 0 stays mirrored on the model. */
export async function repackProviders(sql: Sql, name: string) {
  const rows = await sql<{ provider_id: string; base_url: string; api_key: string; model_id: string; health_since: string; paused_at: string | null }>`
    select provider_id, base_url, api_key, model_id, health_since::text as health_since, paused_at::text as paused_at
    from catalog_providers where model_name = ${name} order by slot
  `;
  if (!rows.length) return;
  await sql`delete from catalog_providers where model_name = ${name}`;
  for (const [slot, row] of rows.entries()) {
    await sql`
      insert into catalog_providers (model_name, slot, provider_id, base_url, api_key, model_id, health_since, paused_at)
      values (${name}, ${slot}, ${row.provider_id}, ${row.base_url}, ${row.api_key}, ${row.model_id}, ${row.health_since}::timestamptz, ${row.paused_at}::timestamptz)
    `;
  }
  await sql`update catalog_models set base_url = ${rows[0]!.base_url}, api_key = ${rows[0]!.api_key} where name = ${name}`;
}

/** Pause and later remove providers that only ever fail. A provider is removed
 * only while another one of the same model has answered within the last day, so
 * an outage on our side can neither empty a model nor delete a working key. */
export async function runProviderCare(now = Date.now()): Promise<{ paused: number; resumed: number; removed: number }> {
  return withTransaction(async (sql) => {
    const result = { paused: 0, resumed: 0, removed: 0 };
    const [rules] = await sql<{ enabled: boolean; pause_hours: number; remove_days: number }>`
      select enabled, pause_hours, remove_days from provider_care where id for update
    `;
    if (!rules) return result;
    await sql`update provider_care set checked_at = now() where id`;
    if (!rules.enabled) {
      await sql`update catalog_providers set paused_at = null where paused_at is not null`;
      return result;
    }
    // Taken in the same order as the admin form: the model first, then its slots.
    await sql`select name from catalog_models where lower(name) not like 'service:%' order by name for update`;
    const slots = await sql<Slot>`
      select provider_id, model_name, slot, paused_at is not null as paused from catalog_providers
      where lower(model_name) not like 'service:%' order by model_name, slot
    `;
    const hours = await sql<Hour>`
      select u.provider_id, p.model_name, (extract(epoch from u.bucket) * 1000)::bigint as hour, sum(u.accepted)::bigint as accepted,
        coalesce(jsonb_agg(u.error_counts), '[]'::jsonb) as errors
      from provider_usage_hourly u join catalog_providers p on p.provider_id = u.provider_id and p.model_name = u.model_name
      where u.bucket >= now() - make_interval(days => ${Number(rules.remove_days) + 2}) and u.bucket >= p.health_since - interval '1 hour'
      group by u.provider_id, p.model_name, u.bucket
    `;
    const byProvider = new Map<string, ProviderHours[]>();
    for (const row of hours) {
      const errors: Record<string, number> = {};
      for (const part of row.errors ?? []) for (const [code, count] of Object.entries(part ?? {})) errors[code] = (errors[code] ?? 0) + Number(count);
      const key = `${row.model_name}\n${row.provider_id}`;
      byProvider.set(key, [...byProvider.get(key) ?? [], { hour: Number(row.hour), accepted: Number(row.accepted), errors }]);
    }
    const models = new Map<string, Slot[]>();
    for (const slot of slots) models.set(slot.model_name, [...models.get(slot.model_name) ?? [], slot]);
    for (const [name, list] of models) {
      const judged = list.map((slot) => {
        const rows = byProvider.get(`${name}\n${slot.provider_id}`) ?? [];
        const answered = rows.some((row) => row.hour >= now - 25 * 3_600_000 && row.accepted > (row.errors.stream ?? 0) + (row.errors.empty ?? 0));
        return { slot, answered, ...judgeProvider(rows, { pauseHours: Number(rules.pause_hours), removeDays: Number(rules.remove_days) }, now) };
      });
      const alive = judged.some((item) => item.verdict === "ok" && item.answered);
      let removed = false;
      for (const item of judged) {
        const id = item.slot.provider_id;
        if (alive && item.verdict === "remove") {
          await sql`
            insert into removed_providers (provider_id, model_name, base_url, api_key, model_id, reason)
            select provider_id, model_name, base_url, api_key, model_id, ${item.reason} from catalog_providers where provider_id = ${id} and model_name = ${name}
            on conflict (provider_id) do update set model_name = excluded.model_name, base_url = excluded.base_url, api_key = excluded.api_key,
              model_id = excluded.model_id, reason = excluded.reason, removed_at = now()
          `;
          await sql`delete from catalog_providers where provider_id = ${id} and model_name = ${name}`;
          removed = true;
          result.removed += 1;
        } else if (alive && item.verdict !== "ok" && !item.slot.paused) {
          await sql`update catalog_providers set paused_at = now() where provider_id = ${id} and model_name = ${name}`;
          result.paused += 1;
        } else if (item.slot.paused && (!alive || item.verdict === "ok")) {
          await sql`update catalog_providers set paused_at = null where provider_id = ${id} and model_name = ${name}`;
          result.resumed += 1;
        }
      }
      if (removed) await repackProviders(sql, name);
    }
    // Removed keys are kept only long enough to undo a mistake.
    await sql`delete from removed_providers where removed_at < now() - interval '30 days'`;
    return result;
  });
}

/** Paused providers get no ordinary traffic, so a tiny request checks whether they came back. */
async function probePaused() {
  const sql = await getSql();
  const models = await sql<{ model_name: string }>`select distinct model_name from catalog_providers where paused_at is not null order by model_name limit 10`;
  if (!models.length) return;
  const { loadCatalog, builtinTargets, callChat } = await import("./proxy.server");
  for (const { model_name: name } of models) {
    const targets = builtinTargets(await loadCatalog(name), "probe");
    if (targets instanceof Response) continue;
    for (const target of targets.filter((item) => item.paused)) {
      await callChat(target.url, target.headers, { model: target.model || name, stream: false, max_tokens: 16, messages: [{ role: "user", content: "ok" }] },
        AbortSignal.timeout(20_000), target.secret)
        .then((attempt) => attempt.response.text())
        .catch(() => undefined);
    }
  }
}

const EVERY_MS = 30 * 60_000;
let nextRun = Date.now() + 2 * 60_000;
let running = false;
/** Called from ordinary chat traffic; never delays or fails an answer. */
export function careForProviders() {
  if (running || Date.now() < nextRun) return;
  running = true;
  nextRun = Date.now() + EVERY_MS;
  void probePaused().catch(() => undefined).then(() => runProviderCare())
    .then((done) => { if (done.paused || done.removed || done.resumed) console.info("[provider-care]", done); })
    .catch((error: unknown) => console.warn("[provider-care] skipped", error instanceof Error ? error.name : "error"))
    .finally(() => { running = false; });
}
