import { z } from "zod";
import { getSql } from "@/lib/db";
import { aiSettingsPatch } from "@/lib/ai/ai-settings";
import { forgetMemoryCopy, readAiSettings, readWornLook, writeAiSettings } from "@/lib/ai/ai-settings.server";
import { readAssistantName, writeAssistantName } from "@/lib/ai/assistant-name.server";
import { DEFAULT_NAME } from "@/lib/ai/defaults";
import { TONES, TOPICS } from "@/lib/ai/interest-topics";
import { MCP_MAX, type AccountMcpChange, type AccountMcpLink } from "@/lib/ai/mcp";
import { galleryCard, MCP_GALLERY } from "@/lib/ai/mcp-gallery";
import { changeAccountMcp, listAccountMcp } from "@/lib/ai/mcp-settings.server";
import { parseMemoryInput } from "@/lib/ai/memory-doc";
import { readMemoryProfile, writeMemoryProfile } from "@/lib/ai/memory-store.server";
import { voiceReplyReady } from "@/lib/ai/voice-reply.server";
import { mobileError } from "./http.server";

/** The whole page "AI chat settings" for the app: the same tables as the site has. */
export async function aiSettingsFor(userId: string) {
  const sql = await getSql();
  const [own, name, memory, mcp, interests, voiceReady, look] = await Promise.all([
    readAiSettings(userId), readAssistantName(userId, userId), memoryView(userId), listAccountMcp(userId).catch(() => [] as AccountMcpLink[]),
    sql<{ topics: string; tone: string }>`select topics, tone from user_interests where user_id = ${userId}`, voiceReplyReady(), readWornLook(userId),
  ]);
  return {
    name: name ?? "", usualName: DEFAULT_NAME, face: own.face, look, prompt: own.prompt ?? "", voice: own.voice, voiceReady, memory,
    mcp: { max: MCP_MAX, rows: mcp.map(link), cards: MCP_GALLERY.map((card) => ({ id: card.id, name: card.name, endpoint: card.endpoint, about: card.about.ru, example: card.example.ru })) },
    interests: { topics: (interests[0]?.topics ?? "").split(",").filter(Boolean), tone: interests[0]?.tone ?? "clear", allTopics: TOPICS.map(({ id, label }) => ({ id, label })), allTones: TONES.map(({ id, label }) => ({ id, label })) },
  };
}
const link = (row: AccountMcpLink) => ({ id: row.id, name: row.label, endpoint: row.endpoint, about: galleryCard(row.endpoint)?.about.ru ?? "", on: row.enabled, always: row.mode === "always", ok: row.status === "ready", secret: row.authenticated, revision: row.revision,
  tools: [...row.readOnlyTools, ...row.unmarkedTools].map((tool) => ({ name: tool, on: row.enabledTools.includes(tool), reads: row.readOnlyTools.includes(tool) })), blocked: row.tools.filter((tool) => !row.readOnlyTools.includes(tool) && !row.unmarkedTools.includes(tool)).length });
async function memoryView(userId: string) {
  const now = await readMemoryProfile(userId);
  return now.ok ? { ok: true, on: now.settings.enabled, rows: now.entries.map(({ id, text, updatedAt }) => ({ id, text, at: updatedAt })) } : { ok: false, on: false, rows: [] };
}

const identity = { id: z.uuid(), revision: z.number().int().positive().max(2_147_483_647) };
const change = z.discriminatedUnion("action", [
  z.object({ action: z.literal("add"), endpoint: z.string().max(300), label: z.string().max(40).default(""), token: z.string().max(2048).optional() }),
  z.object({ action: z.literal("update"), ...identity, enabled: z.boolean(), mode: z.enum(["auto", "always"]), enabledTools: z.array(z.string().min(1).max(80)).max(32) }),
  z.object({ action: z.literal("refresh"), ...identity, token: z.string().max(2048).optional(), removeToken: z.boolean().optional() }),
  z.object({ action: z.literal("remove"), ...identity }),
]);
const MCP_SAYS: Record<string, string> = {
  MCP_INVALID_ENDPOINT: "Нужен открытый адрес https без параметров, логина и пароля", MCP_INVALID_TOKEN: "Токен записан неверно", MCP_ALREADY_ADDED: "Этот сервер уже подключён", MCP_LIMIT: "Можно подключить до восьми серверов",
  MCP_PROBE_FAILED: "Сервер не ответил как MCP. Проверьте адрес и токен", MCP_BUSY: "Подождите немного перед следующей проверкой", MCP_CONFLICT: "Настройки изменились на другом устройстве. Обновите страницу", MCP_STORAGE_UNAVAILABLE: "Хранилище токенов недоступно",
};
export async function aiSettingsAct(userId: string, body: Record<string, unknown>) {
  const { action } = body;
  if (action === "save") {
    let patch;
    try { patch = aiSettingsPatch(body); } catch (error) { return mobileError(400, error instanceof Error ? error.message : "Не сохранилось"); }
    await writeAiSettings(userId, patch);
  } else if (action === "name") await writeAssistantName(userId, userId, typeof body.name === "string" ? body.name : "");
  else if (action === "memory") {
    let input;
    try { input = parseMemoryInput({ ...(body.edit as object | undefined), mode: "edit" }); } catch (error) { return mobileError(400, error instanceof Error ? error.message : "Не сохранилось"); }
    const done = await writeMemoryProfile(userId, input);
    forgetMemoryCopy(userId);
    if (!done.ok) return mobileError(done.error === "REJECTED" ? 400 : 503, done.message);
  } else if (action === "mcp") {
    const asked = change.safeParse(body.change);
    if (!asked.success) return mobileError(400, "Настройки подключения записаны неверно");
    try { await changeAccountMcp(userId, asked.data as AccountMcpChange, AbortSignal.timeout(25_000)); } catch (error) {
      const said = MCP_SAYS[error instanceof Error ? error.message : ""];
      return mobileError(said ? 400 : 503, said ?? "Подключение сейчас не отвечает");
    }
  } else if (action === "interests") {
    const topics = [...new Set((Array.isArray(body.topics) ? body.topics : []).filter((id): id is string => TOPICS.some((topic) => topic.id === id)))].slice(0, 8);
    const tone = TONES.find((one) => one.id === body.tone)?.id ?? "clear", sql = await getSql();
    await sql`insert into user_interests (user_id, topics, tone, skipped, updated_at) values (${userId}, ${topics.join(",")}, ${tone}, ${!topics.length}, now())
      on conflict (user_id) do update set topics = excluded.topics, tone = excluded.tone, skipped = excluded.skipped, updated_at = now()`;
  } else return mobileError(400, "Действие не найдено");
  return aiSettingsFor(userId);
}
