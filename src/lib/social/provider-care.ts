import { createServerFn } from "@tanstack/react-start";
import { MAX_MODEL_PROVIDERS } from "@/lib/ai/model-access";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql, withTransaction } from "@/lib/db";
import { assertAdmin } from "@/lib/social/access";

export type CareRow = { id: string; model: string; host: string; upstream: string; at: string; reason: string };
export type ProviderCare = { enabled: boolean; pauseHours: number; removeDays: number; paused: CareRow[]; removed: CareRow[] };

const host = (value: string) => { try { return new URL(value).host; } catch { return value.slice(0, 80); } };
const pick = (value: unknown, min: number, max: number) => {
  const number = Number(value);
  if (!Number.isInteger(number) || number < min || number > max) throw new Error(`Укажите число от ${min} до ${max}`);
  return number;
};
const asId = (input: unknown) => {
  if (typeof input !== "string" || !input || input.length > 120) throw new Error("Провайдер не найден");
  return input;
};

async function read(): Promise<ProviderCare> {
  const sql = await getSql();
  const [rules] = await sql<{ enabled: boolean; pause_hours: number; remove_days: number }>`select enabled, pause_hours, remove_days from provider_care where id`;
  type Row = { provider_id: string; model: string; base_url: string; model_id: string; at: string; reason: string };
  // Keys never leave the server.
  const paused = await sql<Row>`
    select p.provider_id, coalesce(nullif(m.display_name, ''), m.name) as model, p.base_url, p.model_id, p.paused_at::text as at, '' as reason
    from catalog_providers p join catalog_models m on m.name = p.model_name where p.paused_at is not null order by p.paused_at desc
  `;
  const removed = await sql<Row>`
    select r.provider_id, coalesce(nullif(m.display_name, ''), m.name) as model, r.base_url, r.model_id, r.removed_at::text as at, r.reason
    from removed_providers r join catalog_models m on m.name = r.model_name order by r.removed_at desc limit 50
  `;
  const view = (row: Row): CareRow => ({ id: row.provider_id, model: row.model, host: host(row.base_url), upstream: row.model_id, at: row.at, reason: row.reason });
  return { enabled: rules?.enabled !== false, pauseHours: Number(rules?.pause_hours ?? 6), removeDays: Number(rules?.remove_days ?? 7), paused: paused.map(view), removed: removed.map(view) };
}

export const readProviderCare = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => { await assertAdmin(context.userId); return read(); });

export const saveProviderCare = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const raw = (input ?? {}) as Record<string, unknown>;
    return { enabled: raw.enabled === true, pauseHours: pick(raw.pauseHours, 1, 168), removeDays: pick(raw.removeDays, 1, 90) };
  })
  .handler(async ({ context, data }) => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    await sql`update provider_care set enabled = ${data.enabled}, pause_hours = ${data.pauseHours}, remove_days = ${data.removeDays} where id`;
    if (!data.enabled) await sql`update catalog_providers set paused_at = null where paused_at is not null`;
    return read();
  });

/** Return a removed provider as the last slot, or end a pause, with a clean record. */
export const restoreProvider = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(asId)
  .handler(async ({ context, data }) => {
    await assertAdmin(context.userId);
    await withTransaction(async (sql) => {
      const resumed = await sql`update catalog_providers set paused_at = null, health_since = now() where provider_id = ${data} returning provider_id`;
      if (resumed.length) return;
      const [row] = await sql<{ model_name: string }>`select model_name from removed_providers where provider_id = ${data} for update`;
      if (!row) throw new Error("Провайдер не найден");
      await sql`select name from catalog_models where name = ${row.model_name} for update`;
      const [used] = await sql<{ n: number }>`select count(*)::int as n from catalog_providers where model_name = ${row.model_name}`;
      const slot = Number(used?.n ?? 0);
      if (slot >= MAX_MODEL_PROVIDERS) throw new Error(`У модели уже ${MAX_MODEL_PROVIDERS} провайдеров. Сначала освободите место`);
      await sql`
        insert into catalog_providers (model_name, slot, provider_id, base_url, api_key, model_id)
        select model_name, ${slot}, provider_id, base_url, api_key, model_id from removed_providers where provider_id = ${data}
      `;
      await sql`delete from removed_providers where provider_id = ${data}`;
    });
    return read();
  });
