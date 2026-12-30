import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";

/** [known] is false until the account has settings of its own; [prompt] is null while the usual words are used. */
export type AiSettings = { known: boolean; face: string; prompt: string | null; voice: boolean };
export type AiSettingsPatch = { face?: string; prompt?: string; voice?: boolean };
export const AI_FACES = ["pebble", "moon", "spark", "visor", "bloom", "pixel"] as const;

export function aiSettingsPatch(value: unknown): AiSettingsPatch {
  const raw = (value ?? {}) as Record<string, unknown>, patch: AiSettingsPatch = {};
  if (raw.face !== undefined) { if (!(AI_FACES as readonly unknown[]).includes(raw.face)) throw new Error("Такого лица нет"); patch.face = raw.face as string; }
  if (raw.prompt !== undefined) { if (typeof raw.prompt !== "string" || raw.prompt.length > 8_000) throw new Error("Указания длиннее 8000 знаков"); patch.prompt = raw.prompt; }
  if (raw.voice !== undefined) patch.voice = raw.voice === true;
  if (!Object.keys(patch).length) throw new Error("Нечего сохранять");
  return patch;
}
export const getAiSettings = createServerFn({ method: "GET" }).middleware([authMiddleware]).handler(async ({ context }) => {
  const { readAiSettings, readWornLook } = await import("./ai-settings.server"), [own, look] = await Promise.all([readAiSettings(context.userId), readWornLook(context.userId)]);
  return { ...own, look };
});
export const saveAiSettings = createServerFn({ method: "POST" }).middleware([authMiddleware]).validator(aiSettingsPatch)
  .handler(async ({ context, data }) => (await import("./ai-settings.server")).writeAiSettings(context.userId, data));
