import { reasoningCapability, type ReasoningCapability } from "@/lib/ai/reasoning";
import { MAX_MODEL_PROVIDERS } from "@/lib/ai/model-access";
import { createServerFn } from "@tanstack/react-start";
import { getSql, withTransaction } from "@/lib/db";
import { authMiddleware } from "@/lib/auth/middleware";
import { assertAdmin, loadAccess, type Access } from "@/lib/social/access";
import { grantPremium, revokePremium } from "@/lib/social/premium";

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
};

export type PublicModel = { name: string; displayName: string; prompt: string; icon: string; premiumOnly: boolean; popular: boolean; reasoning: ReasoningCapability };

export type AdminProvider = { id?: string; baseUrl: string; apiKey: string; model: string };

export type AdminModel = {
  name: string;
  displayName: string;
  icon: string;
  prompt: string;
  premiumOnly: boolean;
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
  providers: AdminProvider[];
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

function providersOf(value: unknown): AdminProvider[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_MODEL_PROVIDERS) throw new Error("Нужен хотя бы один адрес, не больше десяти");
  return value.map((item) => {
    if (!item || typeof item !== "object") throw new Error("Некорректный адрес");
    const raw = item as { baseUrl?: unknown; apiKey?: unknown; model?: unknown };
    const apiKey = typeof raw.apiKey === "string" ? raw.apiKey.trim().slice(0, 400) : "";
    if (apiKey && /[\r\n]/.test(apiKey)) throw new Error("Ключ не должен содержать переносы");
    const model = typeof raw.model === "string" ? raw.model.trim().slice(0, 120) : "";
    if (model && !MODEL_RE.test(model)) throw new Error("Некорректное имя модели у провайдера");
    const id = typeof (raw as Record<string, unknown>).id === "string" ? String((raw as Record<string, unknown>).id) : "";
    if (id && !/^[0-9a-f-]{36}$/i.test(id)) throw new Error("Некорректный ID провайдера");
    return { id: id || undefined, baseUrl: catalogUrl(raw.baseUrl), apiKey, model };
  });
}

function saveInput(input: unknown): SaveModelInput {
  if (!input || typeof input !== "object") throw new Error("Некорректная модель");
  const raw = input as Record<string, unknown>;
  const name = modelName(raw.name);
  const previousName = typeof raw.previousName === "string" && raw.previousName.trim() ? modelName(raw.previousName) : "";
  return {
    name,
    displayName: displayOf(raw.displayName, name),
    icon: modelIcon(raw.icon),
    prompt: typeof raw.prompt === "string" ? raw.prompt.trim().slice(0, 8000) : "",
    premiumOnly: typeof raw.premiumOnly === "boolean" ? raw.premiumOnly : undefined,
    providers: providersOf(raw.providers),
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

async function readPublicModels(): Promise<PublicModel[]> {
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
    api_key: string | null;
    system_prompt: string | null;
    premium_only: boolean;
  }>`
    select name, display_name, icon, base_url, api_key, system_prompt, premium_only
    from catalog_models
    order by created_at asc, name asc
  `;
  const links = await sql<{ model_name: string; base_url: string | null; api_key: string | null; model_id: string | null; provider_id: string; slot: number | string }>`
    select model_name, base_url, api_key, model_id, slot, provider_id
    from catalog_providers
    order by slot asc
  `;
  const byName = new Map<string, AdminProvider[]>();
  for (const link of links) {
    const list = byName.get(link.model_name) ?? [];
    list.push({
      id: link.provider_id,
      baseUrl: link.base_url?.trim() || "https://api.x.ai/v1",
      apiKey: link.api_key || "",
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
      prompt: row.system_prompt || "",
      providers: stored.length ? stored : [{ baseUrl: row.base_url || "https://api.x.ai/v1", apiKey: row.api_key || "", model: "" }],
    };
  });
}

async function writeProviders(modelName: string, providers: AdminProvider[]) {
  const sql = await getSql();
  const rows = providers.map((provider, slot) => ({ slot, id: provider.id || crypto.randomUUID(), base: provider.baseUrl, key: provider.apiKey, model: provider.model }));
  if (new Set(rows.map(row => row.id)).size !== rows.length) throw new Error("Провайдер повторяется");
  const first = providers[0];
  await sql`with input as (select * from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) as r(slot int,id text,base text,key text,model text)),
    saved as (insert into catalog_providers(model_name,slot,provider_id,base_url,api_key,model_id)
      select ${modelName},slot,id,base,key,model from input where true
      on conflict(model_name,slot) do update set provider_id=excluded.provider_id,base_url=excluded.base_url,api_key=excluded.api_key,model_id=excluded.model_id returning slot),
    removed as (delete from catalog_providers where model_name=${modelName} and slot >= ${rows.length}),
    mirrored as (update catalog_models set base_url=${first.baseUrl},api_key=${first.apiKey} where name=${modelName})
    select count(*) from saved`;

}

async function readMembers(search = ""): Promise<MemberRow[]> {
  const sql = await getSql();
  const rows = await sql<{
    id: string;
    name: string;
    email: string;
    image: string | null;
    role: string | null;
    banned: boolean | null;
    premium_until: string | null;
    created_at: string;
  }>`
    select u.id,
           u.name,
           u.email,
           u.image,
           u."createdAt"::text as created_at,
           m.role,
           (m.banned_at is not null) as banned,
           case when g.until_at > now() then g.until_at::text else null end as premium_until
    from "user" u
    left join members m on m.user_id = u.id
    left join premium_grants g on g.user_id = u.id
    where ${search} = '' or strpos(lower(u.email), ${search}) > 0 or strpos(lower(u.name), ${search}) > 0
    order by u."createdAt" asc
    limit 200
  `;
  return rows.map((row) => ({
    id: row.id,
    name: row.name || "Участник",
    email: row.email,
    image: row.image,
    role: row.role === "admin" ? "admin" : "member",
    banned: Boolean(row.banned),
    premiumUntil: row.premium_until,
    createdAt: row.created_at,
  }));
}

export const getAccess = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<Access> => {
    return loadAccess(context.userId);
  });

export const listAdminIds = createServerFn({ method: "GET" }).handler(async (): Promise<string[]> => {
  const sql = await getSql();
  const rows = await sql<{ user_id: string }>`select user_id from members where role = 'admin' limit 40`;
  return rows.map((row) => row.user_id);
});

export const listModels = createServerFn({ method: "GET" }).handler(async (): Promise<PublicModel[]> => {
  return readPublicModels();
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
    const sql = await getSql();
    const previous = data.previousName;
    if (!previous) {
      const existing = await sql<{ name: string }>`select name from catalog_models where name = ${data.name}`;
      if (existing.length) throw new Error("Такая модель уже есть");
      const first = data.providers[0];
      await sql`
        insert into catalog_models (name, display_name, base_url, api_key, system_prompt, icon, premium_only)
        values (${data.name}, ${data.displayName}, ${first.baseUrl}, ${first.apiKey}, ${data.prompt}, ${data.icon}, ${data.premiumOnly ?? false})
      `;
      if (data.name.toLowerCase().startsWith("service:")) await sql`update catalog_models set api_enabled=false where name=${data.name}`;
      await writeProviders(data.name, data.providers);
      return readAdminModels();
    }
    if (previous !== data.name) {
      const clash = await sql<{ name: string }>`select name from catalog_models where name = ${data.name}`;
      if (clash.length) throw new Error("Такая модель уже есть");
    }
    const current = await sql<{ name: string }>`select name from catalog_models where name = ${previous}`;
    if (!current.length) throw new Error("Модель не найдена");
    await sql`
      update catalog_models
      set name = ${data.name}, display_name = ${data.displayName}, system_prompt = ${data.prompt}, icon = ${data.icon}, premium_only = coalesce(${data.premiumOnly ?? null}, premium_only)
      where name = ${previous}
    `;
    if (data.name.toLowerCase().startsWith("service:")) await sql`update catalog_models set api_enabled=false where name=${data.name}`;
    await writeProviders(data.name, data.providers);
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
  .handler(async ({ context }): Promise<MemberRow[]> => {
    await assertAdmin(context.userId);
    return readMembers();
  });

export const findAdminMembers = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => typeof input === "string" ? input.trim().slice(0, 254).toLowerCase() : "")
  .handler(async ({ context, data }) => {
    await assertAdmin(context.userId);
    return readMembers(data);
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
    return readMembers();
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
  .handler(async ({ context, data }): Promise<MemberRow[]> => {
    await assertAdmin(context.userId);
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
    return readMembers();
  });

export const setBan = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!input || typeof input !== "object") throw new Error("Участник не найден");
    const raw = input as { id?: unknown; banned?: unknown };
    if (typeof raw.banned !== "boolean") throw new Error("Некорректное действие");
    return { id: asId(raw.id), banned: raw.banned };
  })
  .handler(async ({ context, data }): Promise<MemberRow[]> => {
    await assertAdmin(context.userId);
    if (data.id === context.userId) throw new Error("Себя заблокировать нельзя");
    const sql = await getSql();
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
    return readMembers();
  });

export const setRole = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!input || typeof input !== "object") throw new Error("Участник не найден");
    const raw = input as { id?: unknown; role?: unknown };
    if (raw.role !== "admin" && raw.role !== "member") throw new Error("Некорректная роль");
    return { id: asId(raw.id), role: raw.role };
  })
  .handler(async ({ context, data }): Promise<MemberRow[]> => {
    await assertAdmin(context.userId);
    if (data.id === context.userId && data.role !== "admin") throw new Error("Себя снять нельзя");
    const sql = await getSql();
    const users = await sql<{ id: string }>`select id from "user" where id = ${data.id}`;
    if (!users.length) throw new Error("Участник не найден");
    if (data.role === "admin") {
      await sql`
        insert into members (user_id, role, banned_at)
        values (${data.id}, 'admin', null)
        on conflict (user_id) do update set role = 'admin', banned_at = null
      `;
      return readMembers();
    }
    const updated = await sql<{ user_id: string }>`
      update members
      set role = 'member'
      where user_id = ${data.id}
        and role = 'admin'
        and (select count(*) from members where role = 'admin') > 1
      returning user_id
    `;
    if (!updated.length) {
      const current = await sql<{ role: string | null }>`select role from members where user_id = ${data.id}`;
      if (current[0]?.role === "admin") throw new Error("Последнего администратора снять нельзя");
    }
    return readMembers();
  });

export const setMemberPremium = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!input || typeof input !== "object") throw new Error("Участник не найден");
    const raw = input as { id?: unknown; grant?: unknown };
    if (typeof raw.grant !== "boolean") throw new Error("Некорректное действие");
    return { id: asId(raw.id), grant: raw.grant };
  })
  .handler(async ({ context, data }): Promise<MemberRow[]> => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    const users = await sql<{ id: string }>`select id from "user" where id = ${data.id}`;
    if (!users.length) throw new Error("Участник не найден");
    if (data.grant) await grantPremium(data.id, context.userId);
    else await revokePremium(data.id);
    return readMembers();
  });

export type AttemptRow = {
  id: string;
  who: string;
  model: string;
  mode: string;
  ok: boolean;
  note: string;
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
      note: string;
      created_at: string;
    }>`
      select a.id,
             a.model,
             a.mode,
             a.ok,
             a.note,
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
      note: row.note,
      createdAt: row.created_at,
    }));
  });

export type ChatStats = {
  requests: number;
  ok: number;
  tokens: number;
  days: { day: string; requests: number; tokens: number }[];
  models: { model: string; requests: number; tokens: number; icon: string }[];
  providers: { model: string; id: string; slot: number; host: string; upstream: string; source: string; requests: number; accepted: number; errors: number; avgMs: number }[];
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
    const providers = await sql<{ model: string; id: string; slot: number; host: string; upstream: string; source: string; requests: number; accepted: number; errors: number; avg_ms: number }>`
      select coalesce(nullif(c.display_name,''),p.model_name) as model,p.provider_id as id,coalesce(max(cp.slot),max(p.slot))::int as slot,p.provider_host as host,p.upstream_model as upstream,p.source,
        sum(p.requests)::bigint as requests,sum(p.accepted)::bigint as accepted,sum(p.errors)::bigint as errors,
        (sum(p.elapsed_ms)/greatest(sum(p.requests),1))::int as avg_ms
      from provider_usage_hourly p left join catalog_models c on c.name=p.model_name
      left join catalog_providers cp on cp.provider_id=p.provider_id and cp.model_name=p.model_name
      where p.bucket >= now()-interval '14 days'
      group by 1,p.provider_id,p.provider_host,p.upstream_model,p.source order by sum(p.requests) desc limit 100`;
    const row = totals[0];
    return {
      providers: providers.map(p => ({ model:p.model,id:p.id,slot:Number(p.slot),host:p.host,upstream:p.upstream,source:p.source,requests:Number(p.requests),accepted:Number(p.accepted),errors:Number(p.errors),avgMs:Number(p.avg_ms) })),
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

async function readImageModels(): Promise<ImageModel[]> {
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
    api_key: string | null;
    icon: string | null;
    request_config: unknown;
  }>`
    select name, display_name, base_url, api_key, icon, request_config
    from image_models
    order by created_at asc, name asc
  `;
  return rows.map((row) => ({
    name: row.name,
    displayName: row.display_name || row.name,
    baseUrl: row.base_url?.trim() || DEFAULT_IMAGE_BASE,
    hasKey: Boolean(row.api_key && row.api_key.length > 0),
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
    api_key: string | null;
    voice: string | null;
  }>`
    select name, display_name, base_url, api_key, voice
    from tts_models
    order by created_at asc, name asc
  `;
  return rows.map((row) => ({
    name: row.name,
    displayName: row.display_name || row.name,
    baseUrl: row.base_url?.trim() || DEFAULT_TTS_BASE,
    voice: row.voice || "alloy",
    hasKey: Boolean(row.api_key && row.api_key.length > 0),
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
    const sql = await getSql();
    const gone = await sql<{ name: string }>`
      delete from tts_models where name = ${data} returning name
    `;
    if (!gone.length) throw new Error("Модель не найдена");
    return readAdminTtsModels();
  });

export const clearAttempts = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<{ ok: true }> => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    await sql`delete from chat_attempts`;
    return { ok: true };
  });
