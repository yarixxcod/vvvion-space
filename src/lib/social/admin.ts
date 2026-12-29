import { FEED_MODERATION_MODEL } from "@/lib/ai/service-model";
import { reasoningCapability, type ReasoningCapability } from "@/lib/ai/reasoning";
import { MAX_MODEL_PROVIDERS } from "@/lib/ai/model-access";
import { headerLatencyUpperBound, summarizeProviderErrors } from "@/lib/ai/provider-usage";
import { createServerFn } from "@tanstack/react-start";
import { setResponseHeader } from "@tanstack/react-start/server";
import { getSql, withTransaction } from "@/lib/db";
import { authMiddleware } from "@/lib/auth/middleware";
import { assertActive, assertAdmin, loadAccess, type Access } from "@/lib/social/access";
import { lockMemberAdministration } from "@/lib/social/admin-members.server";
import { isPremium, grantPremium, revokePremium } from "@/lib/social/premium";

export type { Access };

export type MemberRow = {
  id: string;
  name: string;
  email: string;
  image: string | null;
  role: "admin" | "member";
  banned: boolean;
  premiumUntil: string | null;
  createdAt: string;
  balance: number;
};

export type PublicModel = { name: string; displayName: string; prompt: string; icon: string; premiumOnly: boolean; popular: boolean; reasoning: ReasoningCapability };

export type AdminProvider = { id?: string; baseUrl: string; hasKey: boolean; model: string };
type ProviderInput = Omit<AdminProvider, "hasKey"> & { apiKey: string; clearKey: boolean; keepLegacyKey: boolean };

export type AdminModel = {
  name: string;
  displayName: string;
  icon: string;
  prompt: string;
  premiumOnly: boolean;
  forgeEnabled: boolean;
  providers: AdminProvider[];
};

const MODEL_RE = /^[A-Za-z0-9._:/-]+$/;

function asId(value: unknown): string {
  if (typeof value !== "string") throw new Error("Участник не найден");
  const id = value.trim();
  if (!id || id.length > 128 || /[\s"'<>]/.test(id)) throw new Error("Участник не найден");
  return id;
}

function modelName(value: unknown): string {
  if (typeof value !== "string") throw new Error("Некорректное имя модели");
  const name = value.trim();
  if (!name || name.length > 80 || !MODEL_RE.test(name)) throw new Error("Некорректное имя модели");
  return name;
}

function catalogUrl(value: unknown): string {
  const raw = typeof value === "string" && value.trim() ? value.trim() : "https://api.x.ai/v1";
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("Эндпойнт должен быть адресом http:// или https://");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("Эндпойнт: только http или https");
  if (url.username || url.password) throw new Error("Не кладите ключ в адрес");
  const host = url.hostname.toLowerCase();
  if (host === "metadata.google.internal" || host === "169.254.169.254") throw new Error("Этот адрес недоступен");
  url.search = "";
  url.hash = "";
  const out = url.toString().replace(/\/$/, "");
  if (out.length > 300) throw new Error("Слишком длинный эндпойнт");
  return out;
}

function displayOf(value: unknown, fallback: string): string {
  const name = typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, 48) : "";
  return name || fallback;
}

type SaveModelInput = {
  name: string;
  displayName: string;
  icon: string;
  prompt: string;
  premiumOnly?: boolean;
  providers: ProviderInput[];
  previousName: string;
};

function modelIcon(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) return "";
  const icon = value.trim();
  if (icon.length > 80_000 || !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(icon)) {
    throw new Error("Иконка не подошла");
  }
  return icon;
}

function publicIcon(value: string | null | undefined): string {
  const icon = (value || "").trim();
  if (!icon || icon.length > 80_000 || !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(icon)) return "";
  return icon;
}

function providersOf(value: unknown): ProviderInput[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_MODEL_PROVIDERS) throw new Error("Нужен хотя бы один адрес, не больше десяти");
  return value.map((item) => {
    if (!item || typeof item !== "object") throw new Error("Некорректный адрес");
    const raw = item as Record<string, unknown>;
    const apiKey = typeof raw.apiKey === "string" ? raw.apiKey.trim().slice(0, 400) : "";
    if (apiKey && /[\r\n]/.test(apiKey)) throw new Error("Ключ не должен содержать переносы");
    const model = typeof raw.model === "string" ? raw.model.trim().slice(0, 120) : "";
    if (model && !MODEL_RE.test(model)) throw new Error("Некорректное имя модели у провайдера");
    const id = typeof raw.id === "string" ? raw.id : "";
    if (id && !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) throw new Error("Некорректный ID провайдера");
    if (raw.clearKey === true && apiKey) throw new Error("Выберите очистку или замену ключа");
    return { id: id || undefined, baseUrl: catalogUrl(raw.baseUrl), apiKey, model, clearKey: raw.clearKey === true, keepLegacyKey: raw.keepLegacyKey === true };
  });
}

function saveInput(input: unknown): SaveModelInput {
  if (!input || typeof input !== "object") throw new Error("Некорректная модель");
  const raw = input as Record<string, unknown>;
  const name = modelName(raw.name);
  const previousName = typeof raw.previousName === "string" && raw.previousName.trim() ? modelName(raw.previousName) : "";
  const providers = providersOf(raw.providers);
  if (name === FEED_MODERATION_MODEL &&
    (providers.length !== 1 || !providers[0].baseUrl.startsWith("https://") || !providers[0].model)) {
    throw new Error("Для модерации нужен один провайдер: HTTPS-адрес, ключ и имя модели.");
  }
  return {
    name,
    displayName: displayOf(raw.displayName, name),
    icon: modelIcon(raw.icon),
    prompt: typeof raw.prompt === "string" ? raw.prompt.trim().slice(0, 8000) : "",
    premiumOnly: typeof raw.premiumOnly === "boolean" ? raw.premiumOnly : undefined,
    providers,
    previousName,
  };
}

function xaiHost(value: string | null | undefined): boolean {
  const host = (value || "").trim().toLowerCase();
  if (!host) return true;
  try {
    const name = new URL(host.startsWith("http") ? host : `https://${host}`).hostname;
    return name === "api.x.ai" || name.endsWith(".x.ai");
  } catch {
    return false;
  }
}

function usableKey(baseUrl: string | null | undefined, apiKey: string | null | undefined, xaiReady: boolean): boolean {
  if ((apiKey || "").trim()) return true;
  return xaiReady && xaiHost(baseUrl);
}

let popularity: { until: number; result: Promise<string[]> } | undefined;

function rankedChatModels(sql: Awaited<ReturnType<typeof getSql>>): Promise<string[]> {
  if (popularity && popularity.until > Date.now()) return popularity.result;
  const result = sql<{ name: string }>`
    with recent as (
      select model, count(*) as requests, sum(total_tokens) as tokens
      from chat_attempts
      where created_at >= now() - interval '14 days' and ok
        and kind = 'builtin' and mode in ('chat', 'web')
      group by model
    ), resolved as (
      select coalesce(c.name, via.model_name) as name, r.requests, r.tokens
      from recent r
      left join catalog_models c on c.name = r.model
      left join lateral (
        select model_name from catalog_providers
        where c.name is null and model_id = r.model and model_id <> ''
        order by slot, model_name limit 1
      ) via on true
    )
    select name from resolved where name is not null
    group by name order by sum(tokens) desc, sum(requests) desc, name
  `.then((rows) => rows.map((row) => row.name)).catch(() => {
    if (popularity?.result === result) popularity.until = Date.now() + 30_000;
    return [];
  });
  popularity = { until: Date.now() + 5 * 60_000, result };
  return result;
}

export async function readPublicModels(): Promise<PublicModel[]> {
  const sql = await getSql();
  const xaiReady = Boolean(process.env.XAI_API_KEY?.trim());
  const rows = await sql<{ name: string; display_name: string | null; system_prompt: string | null; premium_only: boolean; icon: string | null; base_url: string | null; api_key: string | null }>`
    select name, display_name, system_prompt, premium_only, icon, base_url, api_key from catalog_models where lower(name) not like 'service:%' order by created_at asc, name asc
  `;
  const links = await sql<{ model_name: string; base_url: string | null; api_key: string | null; model_id: string | null }>`
    select model_name, base_url, api_key, model_id from catalog_providers order by model_name, slot
  `;
  const byName = new Map<string, { baseUrl: string | null; apiKey: string | null; upstream: string | null }[]>();
  for (const link of links) {
    const list = byName.get(link.model_name) ?? [];
    list.push({ baseUrl: link.base_url, apiKey: link.api_key, upstream: link.model_id });
    byName.set(link.model_name, list);
  }
  const models = rows.flatMap((row) => {
    const stored = byName.get(row.name);
    const list = stored?.length ? stored : [{ baseUrl: row.base_url, apiKey: row.api_key, upstream: null }];
    const primary = list.find((item) => usableKey(item.baseUrl, item.apiKey, xaiReady));
    if (!primary) return [];
    return [{
      name: row.name,
      displayName: row.display_name || row.name,
      premiumOnly: Boolean(row.premium_only),
      prompt: (row.system_prompt || "").trim().slice(0, 8000),
      icon: publicIcon(row.icon),
      reasoning: reasoningCapability(primary.upstream || row.name, row.name, primary.baseUrl || ""),
    }];
  });
  const visible = new Set(models.map((model) => model.name));
  const hot = new Set((await rankedChatModels(sql)).filter((name) => visible.has(name)).slice(0, 3));
  return models.map((model) => ({ ...model, popular: hot.has(model.name) }));
}

async function readAdminModels(): Promise<AdminModel[]> {
  const sql = await getSql();
  const rows = await sql<{
    name: string;
    display_name: string | null;
    icon: string | null;
    base_url: string | null;
    has_key: boolean;
    system_prompt: string | null;
    premium_only: boolean;
    forge_enabled: boolean;
  }>`
    select name, display_name, icon, base_url, coalesce(btrim(api_key), '') <> '' as has_key, system_prompt, premium_only, forge_enabled
    from catalog_models
    order by created_at asc, name asc
  `;
  const links = await sql<{ model_name: string; base_url: string | null; has_key: boolean; model_id: string | null; provider_id: string; slot: number | string }>`
    select model_name, base_url, btrim(api_key) <> '' as has_key, model_id, slot, provider_id
    from catalog_providers
    order by slot asc
  `;
  const byName = new Map<string, AdminProvider[]>();
  for (const link of links) {
    const list = byName.get(link.model_name) ?? [];
    list.push({
      id: link.provider_id,
      baseUrl: link.base_url?.trim() || "https://api.x.ai/v1",
      hasKey: Boolean(link.has_key),
      model: (link.model_id || "").trim(),
    });
    byName.set(link.model_name, list);
  }
  return rows.map((row) => {
    const stored = (byName.get(row.name) ?? []).slice(0, MAX_MODEL_PROVIDERS);
    return {
      name: row.name,
      displayName: row.display_name || row.name,
      icon: publicIcon(row.icon),
      premiumOnly: Boolean(row.premium_only),
      forgeEnabled: Boolean(row.forge_enabled) && !row.name.toLowerCase().startsWith("service:"),
      prompt: row.system_prompt || "",
      providers: stored.length ? stored : [{ baseUrl: row.base_url || "https://api.x.ai/v1", hasKey: Boolean(row.has_key), model: "" }],
    };
  });
}

type StoredProvider = { provider_id: string; base_url: string; api_key: string };

function secretOrigin(value: string | null) {
  try { return new URL(value || "https://api.x.ai/v1").origin; } catch { return ""; }
}

async function writeProviders(
  sql: Awaited<ReturnType<typeof getSql>>,
  name: string,
  providers: ProviderInput[],
  current: { base_url: string | null; api_key: string | null } | undefined,
  stored: StoredProvider[],
) {
  const byId = new Map(stored.map((row) => [row.provider_id, row]));
  const isService = name.toLowerCase().startsWith("service:");
  const xaiReady = Boolean(process.env.XAI_API_KEY?.trim());
  const rows = providers.map((provider, slot) => {
    const matched = provider.id ? byId.get(provider.id) : undefined;
    if (provider.id && !matched) throw new Error("Список провайдеров изменился. Обновите страницу");
    const legacy = !provider.id && provider.keepLegacyKey && !stored.length && current;
    const oldKey = (matched?.api_key || (legacy && legacy.api_key) || "").trim();
    const priorOrigin = secretOrigin(matched?.base_url ?? (legacy ? legacy.base_url : null));
    if (!provider.apiKey && !provider.clearKey && oldKey && priorOrigin !== secretOrigin(provider.baseUrl)) {
      throw new Error(`Провайдер ${slot + 1}: при смене адреса введите новый ключ или явно очистите старый`);
    }
    const key = provider.clearKey ? "" : provider.apiKey || oldKey;
    if (!key && (isService || !usableKey(provider.baseUrl, key, xaiReady))) {
      throw new Error(`Провайдер ${slot + 1}: требуется ключ для этого адреса`);
    }
    return { slot, id: provider.id || crypto.randomUUID(), base: provider.baseUrl, key, model: provider.model };
  });
  if (new Set(rows.map(row => row.id)).size !== rows.length || providers.filter(provider => provider.keepLegacyKey).length > 1) {
    throw new Error("Провайдер повторяется");
  }
  // Sealed before they are compared with the stored ones: an unchanged key must not look new.
  const { lockSecret } = await import("@/lib/seal/secrets");
  for (const row of rows) row.key = lockSecret(row.key);
  const first = rows[0];
  await sql`with input as (select * from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) as r(slot int,id text,base text,key text,model text)),
    saved as (insert into catalog_providers(model_name,slot,provider_id,base_url,api_key,model_id)
      select ${name},slot,id,base,key,model from input where true
      on conflict(model_name,slot) do update set
        health_since=case when (catalog_providers.provider_id,catalog_providers.base_url,catalog_providers.api_key,catalog_providers.model_id)=(excluded.provider_id,excluded.base_url,excluded.api_key,excluded.model_id) then catalog_providers.health_since else now() end,
        paused_at=case when (catalog_providers.provider_id,catalog_providers.base_url,catalog_providers.api_key,catalog_providers.model_id)=(excluded.provider_id,excluded.base_url,excluded.api_key,excluded.model_id) then catalog_providers.paused_at else null end,
        provider_id=excluded.provider_id,base_url=excluded.base_url,api_key=excluded.api_key,model_id=excluded.model_id returning slot),
    removed as (delete from catalog_providers where model_name=${name} and slot >= ${rows.length}),
    mirrored as (update catalog_models set base_url=${first.base},api_key=${first.key} where name=${name})
    select count(*) from saved`;
}

type MemberQuery = { search: string; page: number; filter: "all" | "admin" | "banned" | "premium"; sort: "newest" | "oldest" | "balance" };
export type MemberPage = { rows: MemberRow[]; hasMore: boolean; viewerId: string };

function memberQuery(input: unknown): MemberQuery {
  const raw = input && typeof input === "object" ? input as Partial<MemberQuery> : {};
  return {
    search: typeof raw.search === "string" ? raw.search.trim().slice(0, 254).toLowerCase() : "",
    page: Number.isSafeInteger(raw.page) && Number(raw.page) >= 0 ? Math.min(Number(raw.page), 10000) : 0,
    filter: raw.filter === "admin" || raw.filter === "banned" || raw.filter === "premium" ? raw.filter : "all",
    sort: raw.sort === "oldest" || raw.sort === "balance" ? raw.sort : "newest",
  };
}

async function readMembers(input: MemberQuery, viewerId: string): Promise<MemberPage> {
  const sql = await getSql();
  const rows = await sql<{
    id: string; name: string; email: string; image: string | null;
    role: string | null; banned: boolean; premium_until: string | null;
    created_at: string; balance: number;
  }>`
    select u.id, u.name, u.email, u.image, u."createdAt"::text as created_at, m.role,
           (m.banned_at is not null) as banned,
           case when g.until_at > now() then g.until_at::text else null end as premium_until,
           coalesce(w.balance, 0) as balance
    from "user" u
    left join members m on m.user_id = u.id
    left join premium_grants g on g.user_id = u.id
    left join wallets w on w.user_id = u.id
    where (${input.search} = '' or strpos(lower(u.email), ${input.search}) > 0 or strpos(lower(u.name), ${input.search}) > 0)
      and (${input.filter} = 'all'
        or (${input.filter} = 'admin' and m.role = 'admin')
        or (${input.filter} = 'banned' and m.banned_at is not null)
        or (${input.filter} = 'premium' and g.until_at > now()))
    order by case when ${input.sort} = 'oldest' then u."createdAt" end asc,
             case when ${input.sort} = 'balance' then coalesce(w.balance, 0) end desc,
             case when ${input.sort} <> 'oldest' then u."createdAt" end desc, u.id
    limit 51 offset ${input.page * 50}
  `;
  return { viewerId, hasMore: rows.length > 50, rows: rows.slice(0, 50).map((row) => ({
    id: row.id, name: row.name || "Участник", email: row.email, image: row.image,
    role: row.role === "admin" ? "admin" : "member", banned: row.banned,
    premiumUntil: row.premium_until, createdAt: row.created_at, balance: Number(row.balance),
  })) };
}

export const getAccess = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<Access> => {
    return loadAccess(context.userId);
  });

export const listModels = createServerFn({ method: "GET" }).handler(async (): Promise<PublicModel[]> => {
  return readPublicModels();
});

export const listForgeModels = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    setResponseHeader("Cache-Control", "private, no-store");
    await assertActive(context.userId);
    const sql = await getSql();
    if (!await isPremium(context.userId)) throw new Error("VVVion Premium");
    const enabled = await sql<{ name: string }>`
      select name from catalog_models where forge_enabled and lower(name) not like 'service:%'
    `;
    if (enabled.length === 0) return [];
    const names = new Set(enabled.map(row => row.name));
    return (await readPublicModels()).filter(row => names.has(row.name))
      .map(({ name, displayName, premiumOnly }) => ({ name, displayName, premiumOnly }));
  });

export const setForgeModelEnabled = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const data = input as { name?: unknown; enabled?: unknown } | null;
    if (typeof data?.enabled !== "boolean") throw new Error("Некорректное состояние Forge");
    return { name: modelName(data.name), enabled: data.enabled };
  })
  .handler(async ({ context, data }) => {
    setResponseHeader("Cache-Control", "private, no-store");
    await assertAdmin(context.userId);
    const sql = await getSql();
    const [model] = await sql<{ forge_enabled: boolean }>`
      update catalog_models set forge_enabled = ${data.enabled}
      where name = ${data.name} and lower(name) not like 'service:%'
      returning forge_enabled
    `;
    if (!model) throw new Error("Модель для Forge не найдена");
    return model.forge_enabled;
  });

export const listAdminModels = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<AdminModel[]> => {
    await assertAdmin(context.userId);
    return readAdminModels();
  });

export const saveModel = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(saveInput)
  .handler(async ({ context, data }): Promise<AdminModel[]> => {
    await assertAdmin(context.userId);
    await withTransaction(async (sql) => {
      const previous = data.previousName;
      const isService = data.name.toLowerCase().startsWith("service:");
      const [current] = previous ? await sql<{ base_url: string | null; api_key: string | null }>`
        select base_url, api_key from catalog_models where name = ${previous} for update
      ` : [];
      if (previous && !current) throw new Error("Модель не найдена");
      if (previous !== data.name) {
        const clash = await sql<{ name: string }>`select name from catalog_models where name = ${data.name}`;
        if (clash.length) throw new Error("Такая модель уже есть");
      }
      const stored = previous ? await sql<StoredProvider>`
        select provider_id, base_url, api_key from catalog_providers where model_name = ${previous}
      ` : [];
      if (!previous) {
        const inserted = await sql<{ name: string }>`
          insert into catalog_models (name, display_name, system_prompt, icon, premium_only, api_enabled)
          values (${data.name}, ${data.displayName}, ${data.prompt}, ${data.icon}, ${data.premiumOnly ?? false}, ${!isService})
          on conflict (name) do nothing returning name
        `;
        if (!inserted.length) throw new Error("Такая модель уже есть");
      } else {
        const wasService = previous.toLowerCase().startsWith("service:");
        await sql`
          update catalog_models
          set name = ${data.name}, display_name = ${data.displayName}, system_prompt = ${data.prompt},
            icon = ${data.icon}, premium_only = coalesce(${data.premiumOnly ?? null}, premium_only),
            api_enabled = case when ${isService} then false when ${wasService} then true else api_enabled end,
            forge_enabled = case when ${isService} or ${wasService} then false else forge_enabled end
          where name = ${previous}
        `;
      }
      await writeProviders(sql, data.name, data.providers, current, stored);
    });
    return readAdminModels();
  });

export const removeModel = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(modelName)
  .handler(async ({ context, data }): Promise<AdminModel[]> => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    const count = await sql<{ n: number }>`select count(*) as n from catalog_models where lower(name) not like 'service:%'`;
    if (!data.toLowerCase().startsWith("service:") && Number(count[0]?.n ?? 0) <= 1) throw new Error("Последнюю модель удалить нельзя");
    const gone = await sql<{ name: string }>`
      delete from catalog_models where name = ${data} returning name
    `;
    if (!gone.length) throw new Error("Модель не найдена");
    return readAdminModels();
  });

export const listMembers = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(memberQuery)
  .handler(async ({ context, data }): Promise<MemberPage> => {
    await assertAdmin(context.userId);
    return readMembers(data, context.userId);
  });

export const permanentlyDeleteMember = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const raw = input as { id?: unknown; confirmation?: unknown } | null;
    if (typeof raw?.confirmation !== "string" || raw.confirmation.length > 320) throw new Error("Подтвердите адрес аккаунта.");
    return { id: asId(raw.id), confirmation: raw.confirmation };
  })
  .handler(async ({ context, data }) => {
    await assertAdmin(context.userId);
    const { eraseMember } = await import("./member-erasure.server");
    await eraseMember(context.userId, data.id, data.confirmation);
    return { ok: true };
  });

/** Admin-only wallet adjustment. A unique ledger entry is written in the same transaction. */
export const grantMemberVubli = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!input || typeof input !== "object") throw new Error("Некорректные данные");
    const raw = input as { id?: unknown; amount?: unknown; reason?: unknown };
    const amount = Number(raw.amount);
    if (!Number.isSafeInteger(amount) || amount < 1 || amount > 100_000) {
      throw new Error("Можно начислить от 1 до 100 000 Вубли");
    }
    const reason = typeof raw.reason === "string" ? raw.reason.trim().slice(0, 180) : "";
    if (!reason) throw new Error("Укажите причину начисления");
    return { id: asId(raw.id), amount, reason };
  })
  .handler(async ({ context, data }): Promise<{ ok: true }> => {
    await assertAdmin(context.userId);
    if (data.id === context.userId) throw new Error("Начислить Вубли себе нельзя. Попросите другого администратора.");
    await withTransaction(async (sql) => {
      const target = await sql<{ id: string }>`select id from "user" where id = ${data.id}`;
      if (!target.length) throw new Error("Участник не найден");
      await sql`
        insert into wallets (user_id, balance, last_grant_at)
        values (${data.id}, 0, now()) on conflict (user_id) do nothing
      `;
      const updated = await sql<{ balance: number }>`
        update wallets set balance = balance + ${data.amount}, earned = earned + ${data.amount}
        where user_id = ${data.id} and balance <= 2147483647 - ${data.amount}
          and earned <= 2147483647 - ${data.amount}
        returning balance
      `;
      if (!updated.length) throw new Error("Превышен допустимый баланс");
      const entryId = crypto.randomUUID();
      await sql`
        insert into wallet_ledger
          (id, user_id, kind, bucket, amount, balance_after, ref_type, ref_id, idem_key, meta)
        values
          (${entryId}, ${data.id}, 'adjust', 'earned', ${data.amount}, ${updated[0].balance},
           'admin_grant', ${context.userId}, ${entryId},
           jsonb_build_object('reason', ${data.reason}::text, 'admin_id', ${context.userId}::text))
      `;
    });
    return { ok: true };
  });

export const setBan = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!input || typeof input !== "object") throw new Error("Участник не найден");
    const raw = input as { id?: unknown; banned?: unknown };
    if (typeof raw.banned !== "boolean") throw new Error("Некорректное действие");
    return { id: asId(raw.id), banned: raw.banned };
  })
  .handler(async ({ context, data }): Promise<{ ok: true }> => {
    await assertAdmin(context.userId);
    if (data.id === context.userId) throw new Error("Себя заблокировать нельзя");
    await withTransaction(async (sql) => {
      await lockMemberAdministration(sql, context.userId);
      const target = await sql<{ id: string; role: string | null }>`
        select u.id, m.role
        from "user" u
        left join members m on m.user_id = u.id
        where u.id = ${data.id}
      `;
      if (!target.length) throw new Error("Участник не найден");
      if (target[0]?.role === "admin") throw new Error("Администратора заблокировать нельзя");
      if (data.banned) {
        await sql`
          insert into members (user_id, role, banned_at)
          values (${data.id}, 'member', now())
          on conflict (user_id) do update set banned_at = now()
        `;
        await sql`delete from "session" where "userId" = ${data.id}`;
      } else {
        await sql`
          insert into members (user_id, role, banned_at)
          values (${data.id}, 'member', null)
          on conflict (user_id) do update set banned_at = null
        `;
      }
    });
    return { ok: true };
  });

export const setRole = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!input || typeof input !== "object") throw new Error("Участник не найден");
    const raw = input as { id?: unknown; role?: unknown };
    if (raw.role !== "admin" && raw.role !== "member") throw new Error("Некорректная роль");
    return { id: asId(raw.id), role: raw.role };
  })
  .handler(async ({ context, data }): Promise<{ ok: true }> => {
    await assertAdmin(context.userId);
    if (data.id === context.userId && data.role !== "admin") throw new Error("Себя снять нельзя");
    await withTransaction(async (sql) => {
      await lockMemberAdministration(sql, context.userId);
      const users = await sql<{ id: string }>`select id from "user" where id = ${data.id} for update`;
      if (!users.length) throw new Error("Участник не найден");
      if (data.role === "admin") {
        await sql`
          insert into members (user_id, role, banned_at)
          values (${data.id}, 'admin', null)
          on conflict (user_id) do update set role = 'admin', banned_at = null
        `;
        return;
      }
      const updated = await sql<{ user_id: string }>`
        update members set role = 'member'
        where user_id = ${data.id} and role = 'admin'
          and (select count(*) from members where role = 'admin') > 1
        returning user_id
      `;
      if (!updated.length) {
        const current = await sql<{ role: string | null }>`select role from members where user_id = ${data.id}`;
        if (current[0]?.role === "admin") throw new Error("Последнего администратора снять нельзя");
      }
    });
    return { ok: true };
  });

export const setMemberPremium = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!input || typeof input !== "object") throw new Error("Участник не найден");
    const raw = input as { id?: unknown; grant?: unknown };
    if (typeof raw.grant !== "boolean") throw new Error("Некорректное действие");
    return { id: asId(raw.id), grant: raw.grant };
  })
  .handler(async ({ context, data }): Promise<{ ok: true }> => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    const users = await sql<{ id: string }>`select id from "user" where id = ${data.id}`;
    if (!users.length) throw new Error("Участник не найден");
    if (data.grant) await grantPremium(data.id, context.userId);
    else await revokePremium(data.id);
    return { ok: true };
  });

export type AttemptRow = {
  id: string;
  who: string;
  model: string;
  mode: string;
  ok: boolean;
  createdAt: string;
};

export const listAttempts = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((input: unknown): 5 | 30 => {
    const raw = typeof input === "number" ? input : input && typeof input === "object" ? (input as { days?: unknown }).days : undefined;
    return raw === 30 ? 30 : 5;
  })
  .handler(async ({ context, data }): Promise<AttemptRow[]> => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    const rows = await sql<{
      id: string;
      who: string;
      model: string;
      mode: string;
      ok: boolean;
      created_at: string;
    }>`
      select a.id,
             a.model,
             a.mode,
             a.ok,
             a.created_at::text as created_at,
             coalesce(u.name, case when a.user_id is null then 'Гость' else 'Участник' end) as who
      from chat_attempts a
      left join "user" u on u.id = a.user_id
      where a.created_at >= now() - (${data === 30 ? "30 days" : "5 days"}::interval)
      order by a.created_at desc
      limit 40
    `;
    return rows.map((row) => ({
      id: row.id,
      who: row.who,
      model: row.model,
      mode: row.mode,
      ok: Boolean(row.ok),
      createdAt: row.created_at,
    }));
  });

export type ChatStats = {
  requests: number;
  ok: number;
  tokens: number;
  days: { day: string; requests: number; tokens: number }[];
  models: { model: string; requests: number; tokens: number; icon: string }[];
  modelSpeeds: { id: string; model: string; tokensPerSecond: number; samples: number }[];
  providerTotals: {
    requests: number; reportedUsage: number; promptTokens: number; completionTokens: number;
    cacheReported: number; cachedPromptTokens: number; pricedUsage: number; estimatedCostUsd: number;
  };
  providers: {
    model: string; id: string; slot: number; host: string; upstream: string; source: string;
    modelId: string;
    requests: number; accepted: number; errors: number; avgMs: number;
    errorCounts: { code: string; count: number }[];
    tokensPerSecond: number | null; generationSamples: number;
    p50HeadersMs: ReturnType<typeof headerLatencyUpperBound>;
    p95HeadersMs: ReturnType<typeof headerLatencyUpperBound>;
    p50FailureMs: ReturnType<typeof headerLatencyUpperBound>;
    p95FailureMs: ReturnType<typeof headerLatencyUpperBound>;
    pricedUsage: number; estimatedCostUsd: number;
    reportedUsage: number; promptTokens: number; completionTokens: number;
    cacheReported: number; cachedPromptTokens: number;
  }[];
};

export const chatStats = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<ChatStats> => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    const totals = await sql<{ requests: number; ok: number; tokens: number | string }>`
      select count(*)::int as requests,
             count(*) filter (where ok)::int as ok,
             coalesce(sum(total_tokens), 0)::bigint as tokens
      from chat_attempts
      where created_at >= now() - interval '14 days'
    `;
    const days = await sql<{ day: string; requests: number; tokens: number | string }>`
      select to_char(created_at at time zone 'UTC', 'DD.MM') as day,
             count(*)::int as requests,
             coalesce(sum(total_tokens), 0)::bigint as tokens
      from chat_attempts
      where created_at >= now() - interval '14 days'
      group by to_char(created_at at time zone 'UTC', 'DD.MM'), date_trunc('day', created_at at time zone 'UTC')
      order by date_trunc('day', created_at at time zone 'UTC')
    `;
    const models = await sql<{ model: string; requests: number; tokens: number | string; icon: string | null }>`
      select coalesce(nullif(trim(cm.display_name), ''), nullif(trim(via.display_name), ''), a.model) as model,
             coalesce(nullif(cm.icon, ''), nullif(via.icon, ''), '') as icon,
             count(*)::int as requests,
             coalesce(sum(a.total_tokens), 0)::bigint as tokens
      from chat_attempts a
      left join catalog_models cm on cm.name = a.model
      left join lateral (
        select c.display_name, c.icon
        from catalog_providers p
        join catalog_models c on c.name = p.model_name
        where cm.name is null and p.model_id = a.model and nullif(trim(p.model_id), '') is not null
        order by p.slot asc
        limit 1
      ) via on true
      where a.created_at >= now() - interval '14 days'
      group by 1, 2
      order by coalesce(sum(a.total_tokens), 0) desc, count(*) desc
      limit 8
    `;
    // This summary is independent of the current catalogue. Retiring or editing
    // a provider must not rewrite history or change the 14-day accounting.
    const [providerTotals] = await sql<{
      requests: number; reported_usage: number; prompt_tokens: number; completion_tokens: number;
      cache_reported: number; cached_prompt_tokens: number;
      priced_usage: number; estimated_cost_usd: number | string;
    }>`
      select coalesce(sum(requests),0)::bigint as requests,
        coalesce(sum(reported_usage),0)::bigint as reported_usage,
        coalesce(sum(prompt_tokens),0)::bigint as prompt_tokens,
        coalesce(sum(completion_tokens),0)::bigint as completion_tokens,
        coalesce(sum(cache_reported),0)::bigint as cache_reported,
        coalesce(sum(cached_prompt_tokens),0)::bigint as cached_prompt_tokens,
        coalesce(sum(priced_usage),0)::bigint as priced_usage,
        coalesce(sum(estimated_cost_usd),0) as estimated_cost_usd
      from provider_usage_hourly where bucket >= now()-interval '14 days'
    `;
    // Match the catalogue target identity, not its editable slot/label or its
    // credential value. A key rotation keeps the card; changing host or
    // upstream hides the previous route but still includes it in the summary.
    const catalogue = await sql<{
      model_name: string; display_name: string; provider_id: string; slot: number;
      base_url: string | null; model_id: string | null; has_key: boolean;
    }>`
      select c.name as model_name, coalesce(nullif(c.display_name,''),c.name) as display_name,
        coalesce(cp.provider_id, 'legacy:' || c.name || ':0') as provider_id,
        coalesce(cp.slot,0)::int as slot,
        case when cp.provider_id is not null then cp.base_url else c.base_url end as base_url,
        cp.model_id,
        btrim(coalesce(case when cp.provider_id is not null then cp.api_key else c.api_key end,'')) <> '' as has_key
      from catalog_models c left join catalog_providers cp on cp.model_name = c.name
      where lower(c.name) not like 'service:%'
    `;
    const active = catalogue.flatMap((entry) => {
      let host: string;
      try { host = new URL(entry.base_url?.trim() || "https://api.x.ai/v1").hostname; }
      catch { return []; }
      const usesXaiFallback = (host === "api.x.ai" || host.endsWith(".x.ai")) && Boolean(process.env.XAI_API_KEY);
      if (!entry.has_key && !usesXaiFallback) return [];
      return [{
        model_name: entry.model_name, model: entry.display_name, id: entry.provider_id,
        slot: entry.slot, host, upstream: entry.model_id?.trim() || entry.model_name,
      }];
    });
    const activeData = JSON.stringify(active);
    const modelSpeeds = await sql<{ id: string; model: string; rate: number; samples: number }>`
      with active as (
        select * from jsonb_to_recordset(${activeData}::jsonb)
          as t(model_name text, model text, id text, slot int, host text, upstream text)
      )
      select cp.model_name as id, cp.model, sum(p.generation_samples)::bigint as samples,
        sum(p.generation_rate_sum) / sum(p.generation_samples) as rate
      from provider_usage_hourly p
      join lateral (
        select a.model_name,a.model from active a
        where a.id=p.provider_id and a.host=p.provider_host and a.upstream=p.upstream_model
        order by (a.model_name=p.model_name) desc,a.model_name,a.slot limit 1
      ) cp on true
      where p.bucket >= now()-interval '14 days' and p.generation_samples > 0
      group by cp.model_name,cp.model
      order by sum(p.generation_samples) desc,cp.model_name`;
    const providers = await sql<{
      model_id: string; model: string; id: string; slot: number; host: string; upstream: string; source: string;
      requests: number; accepted: number; errors: number; avg_ms: number;
      error_buckets: Record<string, number>[];
      generation_samples: number; generation_rate_sum: number;
      sampled: number; h250: number; h1000: number; h3000: number; h10000: number; h30000: number;
      failed: number; f250: number; f1000: number; f3000: number; f10000: number; f30000: number;
      priced_usage: number; estimated_cost_usd: number | string;
      reported_usage: number; prompt_tokens: number; completion_tokens: number;
      cache_reported: number; cached_prompt_tokens: number;
    }>`
      with active as (
        select * from jsonb_to_recordset(${activeData}::jsonb)
          as t(model_name text, model text, id text, slot int, host text, upstream text)
      )
      select cp.model_name as model_id,cp.model,p.provider_id as id,cp.slot,p.provider_host as host,p.upstream_model as upstream,p.source,
        sum(p.requests)::bigint as requests,sum(p.accepted)::bigint as accepted,sum(p.errors)::bigint as errors,
        coalesce(jsonb_agg(p.error_counts) filter (where p.error_counts <> '{}'::jsonb), '[]'::jsonb) as error_buckets,
        sum(p.generation_samples)::bigint as generation_samples,
        sum(p.generation_rate_sum) as generation_rate_sum,
        (sum(p.elapsed_ms)/greatest(sum(p.requests),1))::int as avg_ms,
        sum(p.headers_measured)::bigint as sampled,sum(p.headers_le_250)::bigint as h250,
        sum(p.headers_le_1000)::bigint as h1000,sum(p.headers_le_3000)::bigint as h3000,
        sum(p.headers_le_10000)::bigint as h10000,sum(p.headers_le_30000)::bigint as h30000,
        sum(p.failure_measured)::bigint as failed,sum(p.failure_le_250)::bigint as f250,
        sum(p.failure_le_1000)::bigint as f1000,sum(p.failure_le_3000)::bigint as f3000,
        sum(p.failure_le_10000)::bigint as f10000,sum(p.failure_le_30000)::bigint as f30000,
        sum(p.priced_usage)::bigint as priced_usage,sum(p.estimated_cost_usd) as estimated_cost_usd,
        sum(p.reported_usage)::bigint as reported_usage,sum(p.prompt_tokens)::bigint as prompt_tokens,
        sum(p.completion_tokens)::bigint as completion_tokens,sum(p.cache_reported)::bigint as cache_reported,
        sum(p.cached_prompt_tokens)::bigint as cached_prompt_tokens
      from provider_usage_hourly p
      join lateral (
        select a.model_name,a.model,a.slot from active a
        where a.id=p.provider_id and a.host=p.provider_host and a.upstream=p.upstream_model
        order by (a.model_name=p.model_name) desc,a.model_name,a.slot limit 1
      ) cp on true
      where p.bucket >= now()-interval '14 days'
      group by cp.model_name,cp.model,cp.slot,p.provider_id,p.provider_host,p.upstream_model,p.source
      order by sum(p.estimated_cost_usd) desc,sum(p.requests) desc limit 100`;
    const row = totals[0];
    return {
      modelSpeeds: modelSpeeds.map(p => ({ id: p.id, model: p.model, tokensPerSecond: Number(p.rate), samples: Number(p.samples) })),
      providerTotals: {
        requests: Number(providerTotals?.requests ?? 0),
        reportedUsage: Number(providerTotals?.reported_usage ?? 0),
        promptTokens: Number(providerTotals?.prompt_tokens ?? 0),
        completionTokens: Number(providerTotals?.completion_tokens ?? 0),
        cacheReported: Number(providerTotals?.cache_reported ?? 0),
        cachedPromptTokens: Number(providerTotals?.cached_prompt_tokens ?? 0),
        pricedUsage: Number(providerTotals?.priced_usage ?? 0),
        estimatedCostUsd: Number(providerTotals?.estimated_cost_usd ?? 0),
      },
      providers: providers.map(p => {
        const samples = [p.h250,p.h1000,p.h3000,p.h10000,p.h30000].map(Number);
        const failures = [p.f250,p.f1000,p.f3000,p.f10000,p.f30000].map(Number);
        const generationSamples = Number(p.generation_samples);
        const errorCounts = summarizeProviderErrors(p.error_buckets, Number(p.errors));
        return {
          modelId:p.model_id,model:p.model,id:p.id,slot:Number(p.slot),host:p.host,upstream:p.upstream,source:p.source,
          requests:Number(p.requests),accepted:Number(p.accepted),errors:Number(p.errors),avgMs:Number(p.avg_ms),
          errorCounts,generationSamples,
          tokensPerSecond:generationSamples > 0 ? Number(p.generation_rate_sum) / generationSamples : null,
          p50HeadersMs:headerLatencyUpperBound(Number(p.sampled), samples, 0.5),
          p95HeadersMs:headerLatencyUpperBound(Number(p.sampled), samples, 0.95),
          p50FailureMs:headerLatencyUpperBound(Number(p.failed), failures, 0.5),
          p95FailureMs:headerLatencyUpperBound(Number(p.failed), failures, 0.95),
          pricedUsage:Number(p.priced_usage),estimatedCostUsd:Number(p.estimated_cost_usd),
          reportedUsage:Number(p.reported_usage),promptTokens:Number(p.prompt_tokens),
          completionTokens:Number(p.completion_tokens),cacheReported:Number(p.cache_reported),
          cachedPromptTokens:Number(p.cached_prompt_tokens),
        };
      }),
      requests: Number(row?.requests ?? 0),
      ok: Number(row?.ok ?? 0),
      tokens: Number(row?.tokens ?? 0),
      days: days.map((item) => ({ day: item.day, requests: Number(item.requests), tokens: Number(item.tokens) })),
      models: models.map((item) => ({
        model: item.model,
        requests: Number(item.requests),
        tokens: Number(item.tokens),
        icon: publicIcon(item.icon),
      })),
    };
  });

export type ImageModel = { name: string; displayName: string; icon: string };

export type AdminImageModel = ImageModel & {
  baseUrl: string;
  hasKey: boolean;
  requestConfig: string;
};

const DEFAULT_IMAGE_BASE = "https://api.x.ai/v1";

type ImageSaveInput = {
  name: string;
  displayName: string;
  baseUrl: string;
  apiKey: string;
  clearKey: boolean;
  previousName: string;
  icon: string;
  requestConfig: string;
};

function imageSaveInput(input: unknown): ImageSaveInput {
  if (!input || typeof input !== "object") throw new Error("Некорректная модель");
  const raw = input as Record<string, unknown>;
  const name = modelName(raw.name);
  const previousName = typeof raw.previousName === "string" && raw.previousName.trim() ? modelName(raw.previousName) : "";
  const apiKey = typeof raw.apiKey === "string" ? raw.apiKey.trim().slice(0, 400) : "";
  if (apiKey && /[\r\n]/.test(apiKey)) throw new Error("Ключ не должен содержать переносы");
  return {
    name,
    displayName: displayOf(raw.displayName, name),
    baseUrl: catalogUrl(raw.baseUrl),
    apiKey,
    clearKey: raw.clearKey === true,
    previousName,
    icon: modelIcon(raw.icon),
    requestConfig: imageConfig(raw.requestConfig),
  };
}

function imageConfig(value: unknown): string {
  const source = typeof value === "string" && value.trim() ? value : "{}";
  if (source.length > 8000) throw new Error("Настройки картинки слишком длинные");
  let parsed: unknown;
  try { parsed = JSON.parse(source); } catch { throw new Error("Настройки картинки: некорректный JSON"); }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Настройки должны быть JSON-объектом");
  const obj = parsed as Record<string, unknown>;
  // The prompt and model are always supplied by the chat and model selector, not stored as fixed parameters.
  delete obj.prompt;
  delete obj.model;
  for (const key of Object.keys(obj)) if (!["path", "width", "height", "steps", "seed", "n", "size", "response_format", "extra"].includes(key)) throw new Error(`Неизвестная настройка: ${key}`);
  for (const key of ["width", "height", "steps", "seed", "n"]) if (obj[key] !== undefined && ((typeof obj[key] !== "number" || !Number.isSafeInteger(obj[key])) || Number(obj[key]) < (key === "seed" ? 0 : 1) || Number(obj[key]) > (key === "seed" ? 2147483647 : key === "steps" ? 200 : key === "n" ? 4 : 4096))) throw new Error(`Некорректное значение ${key}`);
  if (obj.path !== undefined && (typeof obj.path !== "string" || !/^\/[a-zA-Z0-9/_-]{1,120}$/.test(obj.path))) throw new Error("Путь API должен начинаться с /");
  for (const key of ["size", "response_format"]) if (obj[key] !== undefined && (typeof obj[key] !== "string" || obj[key].length > 80)) throw new Error(`Некорректное значение ${key}`);
  if (obj.extra !== undefined && (!obj.extra || typeof obj.extra !== "object" || Array.isArray(obj.extra) || JSON.stringify(obj.extra).length > 3000)) throw new Error("Некорректные дополнительные параметры");
  return JSON.stringify(obj);
}

export async function readImageModels(): Promise<ImageModel[]> {
  const sql = await getSql();
  const rows = await sql<{ name: string; display_name: string | null }>`
    select name, display_name, icon from image_models order by created_at asc, name asc
  `;
  return rows.map((row) => ({ name: row.name, displayName: row.display_name || row.name, icon: publicIcon((row as { icon?: string }).icon) }));
}

async function readAdminImageModels(): Promise<AdminImageModel[]> {
  const sql = await getSql();
  const rows = await sql<{
    name: string;
    display_name: string | null;
    base_url: string | null;
    has_key: boolean;
    icon: string | null;
    request_config: unknown;
  }>`
    select name, display_name, base_url, coalesce(btrim(api_key), '') <> '' as has_key, icon, request_config
    from image_models
    order by created_at asc, name asc
  `;
  return rows.map((row) => ({
    name: row.name,
    displayName: row.display_name || row.name,
    baseUrl: row.base_url?.trim() || DEFAULT_IMAGE_BASE,
    hasKey: Boolean(row.has_key),
    icon: publicIcon(row.icon),
    requestConfig: JSON.stringify(row.request_config || {}),
  }));
}

export const listImageModels = createServerFn({ method: "GET" }).handler(async (): Promise<ImageModel[]> => {
  return readImageModels();
});

export const listAdminImageModels = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<AdminImageModel[]> => {
    await assertAdmin(context.userId);
    return readAdminImageModels();
  });

export const saveImageModel = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(imageSaveInput)
  .handler(async ({ context, data }): Promise<AdminImageModel[]> => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    const previous = data.previousName;
    if (!previous) {
      const existing = await sql<{ name: string }>`select name from image_models where name = ${data.name}`;
      if (existing.length) throw new Error("Такая модель уже есть");
      await sql`
        insert into image_models (name, display_name, base_url, api_key, icon, request_config)
        values (${data.name}, ${data.displayName}, ${data.baseUrl}, ${data.apiKey}, ${data.icon}, ${data.requestConfig}::jsonb)
      `;
      return readAdminImageModels();
    }
    if (previous !== data.name) {
      const clash = await sql<{ name: string }>`select name from image_models where name = ${data.name}`;
      if (clash.length) throw new Error("Такая модель уже есть");
    }
    const current = await sql<{ name: string }>`select name from image_models where name = ${previous}`;
    if (!current.length) throw new Error("Модель не найдена");
    if (data.clearKey) {
      await sql`
        update image_models
        set name = ${data.name}, display_name = ${data.displayName}, base_url = ${data.baseUrl}, api_key = '', icon = ${data.icon}, request_config = ${data.requestConfig}::jsonb
        where name = ${previous}
      `;
    } else if (data.apiKey) {
      await sql`
        update image_models
        set name = ${data.name}, display_name = ${data.displayName}, base_url = ${data.baseUrl}, api_key = ${data.apiKey}, icon = ${data.icon}, request_config = ${data.requestConfig}::jsonb
        where name = ${previous}
      `;
    } else {
      await sql`
        update image_models
        set name = ${data.name}, display_name = ${data.displayName}, base_url = ${data.baseUrl}, icon = ${data.icon}, request_config = ${data.requestConfig}::jsonb
        where name = ${previous}
      `;
    }
    return readAdminImageModels();
  });

export const removeImageModel = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(modelName)
  .handler(async ({ context, data }): Promise<AdminImageModel[]> => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    const count = await sql<{ n: number }>`select count(*)::int as n from image_models`;
    if (Number(count[0]?.n ?? 0) <= 1) throw new Error("Последнюю модель удалить нельзя");
    const gone = await sql<{ name: string }>`
      delete from image_models where name = ${data} returning name
    `;
    if (!gone.length) throw new Error("Модель не найдена");
    return readAdminImageModels();
  });

export type TtsModel = { name: string; displayName: string; voice: string };

export type AdminTtsModel = TtsModel & {
  baseUrl: string;
  hasKey: boolean;
};

const DEFAULT_TTS_BASE = "https://api.openai.com/v1";

type TtsSaveInput = ImageSaveInput & { voice: string };

function voiceOf(value: unknown) {
  const voice = typeof value === "string" ? value.trim() : "";
  if (!voice) return "alloy";
  if (!/^[\w./:-]{1,80}$/.test(voice)) throw new Error("Голос: латиница, цифры и символы . _ : / -");
  return voice;
}

function ttsSaveInput(input: unknown): TtsSaveInput {
  const base = imageSaveInput(input);
  const raw = input as Record<string, unknown>;
  const given = typeof raw.baseUrl === "string" ? raw.baseUrl.trim() : "";
  return { ...base, baseUrl: given ? base.baseUrl : DEFAULT_TTS_BASE, voice: voiceOf(raw.voice) };
}

async function readAdminTtsModels(): Promise<AdminTtsModel[]> {
  const sql = await getSql();
  const rows = await sql<{
    name: string;
    display_name: string | null;
    base_url: string | null;
    has_key: boolean;
    voice: string | null;
  }>`
    select name, display_name, base_url, coalesce(btrim(api_key), '') <> '' as has_key, voice
    from tts_models
    order by created_at asc, name asc
  `;
  return rows.map((row) => ({
    name: row.name,
    displayName: row.display_name || row.name,
    baseUrl: row.base_url?.trim() || DEFAULT_TTS_BASE,
    voice: row.voice || "alloy",
    hasKey: Boolean(row.has_key),
  }));
}

export const listAdminTtsModels = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<AdminTtsModel[]> => {
    await assertAdmin(context.userId);
    return readAdminTtsModels();
  });

export const saveTtsModel = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(ttsSaveInput)
  .handler(async ({ context, data }): Promise<AdminTtsModel[]> => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    const previous = data.previousName;
    if (!previous) {
      const existing = await sql<{ name: string }>`select name from tts_models where name = ${data.name}`;
      if (existing.length) throw new Error("Такая модель уже есть");
      await sql`
        insert into tts_models (name, display_name, base_url, api_key, voice)
        values (${data.name}, ${data.displayName}, ${data.baseUrl}, ${data.apiKey}, ${data.voice})
      `;
      return readAdminTtsModels();
    }
    if (previous !== data.name) {
      const clash = await sql<{ name: string }>`select name from tts_models where name = ${data.name}`;
      if (clash.length) throw new Error("Такая модель уже есть");
    }
    const current = await sql<{ name: string }>`select name from tts_models where name = ${previous}`;
    if (!current.length) throw new Error("Модель не найдена");
    if (data.clearKey) {
      await sql`
        update tts_models
        set name = ${data.name}, display_name = ${data.displayName}, base_url = ${data.baseUrl}, api_key = '', voice = ${data.voice}
        where name = ${previous}
      `;
    } else if (data.apiKey) {
      await sql`
        update tts_models
        set name = ${data.name}, display_name = ${data.displayName}, base_url = ${data.baseUrl}, api_key = ${data.apiKey}, voice = ${data.voice}
        where name = ${previous}
      `;
    } else {
      await sql`
        update tts_models
        set name = ${data.name}, display_name = ${data.displayName}, base_url = ${data.baseUrl}, voice = ${data.voice}
        where name = ${previous}
      `;
    }
    return readAdminTtsModels();
  });

export const removeTtsModel = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(modelName)
  .handler(async ({ context, data }): Promise<AdminTtsModel[]> => {
    await assertAdmin(context.userId);
    await withTransaction(async (sql) => {
      const models = await sql<{ name: string }>`select name from tts_models order by name for update`;
      if (!models.some((row) => row.name === data)) throw new Error("Модель не найдена");
      if (models.length <= 1) throw new Error("Последнюю модель голоса удалить нельзя");
      await sql`delete from tts_models where name = ${data}`;
    });
    return readAdminTtsModels();
  });
