import { createKey, listKeys, revokeKey } from "@/lib/api/keys.server";
import { readApiSettings } from "@/lib/api/settings.server";
import { listApiModels } from "@/lib/api/models.server";
import { loadAccess } from "@/lib/social/access";
import { isPremium } from "@/lib/social/premium";
import { usageFor } from "@/lib/api/usage.server";
import { mobileError, MobileFailure } from "./http.server";

/** Everything of the page "API" for the app. */
export async function apiKeysFor(userId: string) {
  const [access, settings] = await Promise.all([loadAccess(userId), readApiSettings()]);
  const admin = access.role === "admin";
  if (!settings.enabled && !admin) mobileError(403, "Сервис API выключен");
  const [premium, keys, usage, models] = await Promise.all([isPremium(userId), listKeys(userId), usageFor(userId), listApiModels()]);
  return {
    enabled: settings.enabled, premium, maxKeys: settings.maxKeys, usage, openaiBase: "https://api.vvvion.space/v1", anthropicBase: "https://api.vvvion.space",
    limits: { requests: settings.dailyRequests, tokens: settings.dailyTokens, images: settings.dailyImages, perMinute: settings.perMinute },
    keys: keys.map((key) => ({ id: key.id, name: key.name, mask: `${key.prefix}…${key.last4}`, at: Date.parse(key.createdAt) || 0, usedAt: key.lastUsedAt ? Date.parse(key.lastUsedAt) || 0 : 0, requests: key.requests24h })),
    models: models.map((model) => ({ id: model.id, name: model.displayName, type: model.type })),
  };
}
export async function apiKeysAct(userId: string, body: Record<string, unknown>) {
  try {
    if (body.action === "create") { const made = await createKey(userId, body.name); return { ok: true, key: made.key }; }
    if (body.action === "revoke") return await revokeKey(userId, typeof body.id === "string" ? body.id : "") ? { ok: true } : mobileError(404, "Ключ не найден");
  } catch (error) { if (error instanceof MobileFailure) throw error; if (error instanceof Error && /^[А-ЯЁA]/.test(error.message) && error.name === "Error") mobileError(400, error.message); throw error; }
  return mobileError(400, "Действие не найдено");
}
