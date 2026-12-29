import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql } from "@/lib/db";
import { assertAdmin } from "@/lib/social/access";
import { isEngine, VOICE_ENGINES, type VoiceEngine } from "./voice-engines";

/** The keys of Voice Studio in the admin panel. A key goes to the server and never comes back. */
export type AdminVoiceEngine = { id: VoiceEngine; enabled: boolean; hasKey: boolean; baseUrl: string; workspace: string; model: string; voices: string; /** Works from the variables of the server. */ fromEnv: boolean };
export type VoiceEngineInput = Omit<AdminVoiceEngine, "hasKey" | "fromEnv"> & { apiKey: string };

async function rows(): Promise<AdminVoiceEngine[]> {
  const sql = await getSql();
  const saved = await sql<{ id: VoiceEngine; enabled: boolean; has_key: boolean; base_url: string; workspace: string; model: string; voices: string }>`
    select id, enabled, btrim(api_key) <> '' as has_key, base_url, workspace, model, voices from voice_engines`;
  const { voiceEngines } = await import("./voice-engines.server");
  const live = await voiceEngines();
  return VOICE_ENGINES.map((id) => {
    const row = saved.find((item) => item.id === id);
    return { id, enabled: row?.enabled ?? false, hasKey: row?.has_key ?? false, baseUrl: row?.base_url ?? "", workspace: row?.workspace ?? "", model: row?.model ?? "", voices: row?.voices ?? "", fromEnv: !row && Boolean(live[id]) };
  });
}
export const listVoiceEngines = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => { await assertAdmin(context.userId); return rows(); });

export const saveVoiceEngine = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((value: unknown): VoiceEngineInput => {
    const raw = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
    if (!isEngine(raw.id)) throw new Error("Движок не найден");
    const text = (name: string, size: number) => (typeof raw[name] === "string" ? raw[name].trim().slice(0, size) : "");
    const apiKey = text("apiKey", 400), baseUrl = text("baseUrl", 300), workspace = text("workspace", 80), model = text("model", 120);
    if (/\s/.test(apiKey)) throw new Error("Ключ не должен содержать пробелы и переносы");
    if (baseUrl) { let url: URL; try { url = new URL(baseUrl); } catch { throw new Error("Проверьте адрес"); } if (url.protocol !== "https:" || url.username || url.password) throw new Error("Адрес должен начинаться с https://"); }
    if (raw.id === "qwen-cloud" && raw.enabled === true && !/^[a-z0-9-]{8,80}$/i.test(workspace)) throw new Error("Укажите рабочее пространство Alibaba: латиница, цифры и дефис");
    if (raw.id === "qwen" && raw.enabled === true && !baseUrl) throw new Error("Укажите адрес своего сервера");
    if (raw.id === "qwen" && apiKey && apiKey.length < 32) throw new Error("Токен своего сервера: не короче 32 знаков");
    return { id: raw.id, enabled: raw.enabled === true, apiKey, baseUrl, workspace, model, voices: text("voices", 3_000) };
  })
  .handler(async ({ context, data }) => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    // A saved key never follows the engine to another address: it is entered there again.
    await sql`
      insert into voice_engines (id, enabled, api_key, base_url, workspace, model, voices) values (${data.id}, ${data.enabled}, ${data.apiKey}, ${data.baseUrl}, ${data.workspace}, ${data.model}, ${data.voices})
      on conflict (id) do update set enabled = excluded.enabled, workspace = excluded.workspace, model = excluded.model, voices = excluded.voices, updated_at = now(),
        api_key = case when excluded.api_key <> '' then excluded.api_key when voice_engines.base_url = excluded.base_url then voice_engines.api_key else '' end,
        base_url = excluded.base_url`;
    return rows();
  });
