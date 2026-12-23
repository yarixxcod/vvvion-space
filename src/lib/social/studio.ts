import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql } from "@/lib/db";
import { assertActive, assertAdmin } from "@/lib/social/access";
import { isPremium } from "@/lib/social/premium";
import { videoEndpoint, videoInput, type VideoJob, type VideoModel, type VideoProtocol } from "./studio-core";

export type StudioState = { models: VideoModel[]; jobs: VideoJob[]; premium: boolean; admin: boolean };

export const loadStudio = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<StudioState> => {
    const access = await assertActive(context.userId);
    const { listVideoJobs, listVideoModels } = await import("./studio.server");
    const [models, jobs, premium] = await Promise.all([listVideoModels(), listVideoJobs(context.userId), isPremium(context.userId)]);
    return { models, jobs, premium, admin: access.role === "admin" };
  });

export const startVideo = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(videoInput)
  .handler(async ({ context, data }) => {
    const { createVideoJob } = await import("./studio.server");
    return createVideoJob(context.userId, data);
  });

export const removeVideo = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((value: unknown) => {
    if (typeof value !== "string" || !/^[0-9a-f-]{36}$/.test(value)) throw new Error("Видео не найдено");
    return value;
  })
  .handler(async ({ context, data }) => {
    const { deleteVideoJob } = await import("./studio.server");
    await deleteVideoJob(context.userId, data);
    return { ok: true };
  });

export type AdminVideoModel = VideoModel & { baseUrl: string; hasKey: boolean };
export type AdminVideoInput = {
  name: string; previousName: string; displayName: string; baseUrl: string; apiKey: string;
  protocol: VideoProtocol; premiumOnly: boolean; dailyLimit: number;
};

function modelName(value: unknown): string {
  const name = typeof value === "string" ? value.trim() : "";
  if (!/^[\w./:-]{1,80}$/.test(name)) throw new Error("Имя модели: латиница, цифры и . _ : / -");
  return name;
}

function adminInput(value: unknown): AdminVideoInput {
  if (!value || typeof value !== "object") throw new Error("Некорректная модель");
  const raw = value as Record<string, unknown>;
  const name = modelName(raw.name);
  const protocol = raw.protocol === "openai" ? "openai" : "xai";
  const baseUrl = (typeof raw.baseUrl === "string" ? raw.baseUrl.trim().slice(0, 300) : "") || (protocol === "xai" ? "https://api.x.ai/v1" : "https://api.openai.com/v1");
  videoEndpoint(baseUrl, "/videos");
  const apiKey = typeof raw.apiKey === "string" ? raw.apiKey.trim().slice(0, 400) : "";
  if (/\s/.test(apiKey)) throw new Error("Ключ не должен содержать пробелы и переносы");
  const dailyLimit = Number(raw.dailyLimit);
  if (!Number.isInteger(dailyLimit) || dailyLimit < 1 || dailyLimit > 100) throw new Error("Лимит в сутки: от 1 до 100");
  return {
    name, protocol, baseUrl, apiKey, dailyLimit,
    previousName: raw.previousName ? modelName(raw.previousName) : "",
    displayName: (typeof raw.displayName === "string" ? raw.displayName.trim().slice(0, 48) : "") || name,
    premiumOnly: raw.premiumOnly !== false,
  };
}

async function adminRows(): Promise<AdminVideoModel[]> {
  const sql = await getSql();
  const rows = await sql<{ name: string; display_name: string; base_url: string; has_key: boolean; protocol: VideoProtocol; premium_only: boolean; daily_limit: number }>`
    select name, display_name, base_url, btrim(api_key) <> '' as has_key, protocol, premium_only, daily_limit from video_models order by created_at, name`;
  return rows.map((row) => ({
    name: row.name, displayName: row.display_name || row.name, baseUrl: row.base_url, hasKey: row.has_key,
    protocol: row.protocol, premiumOnly: row.premium_only, dailyLimit: row.daily_limit,
  }));
}

export const listAdminVideoModels = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    await assertAdmin(context.userId);
    return adminRows();
  });

export const saveVideoModel = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(adminInput)
  .handler(async ({ context, data }) => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    if (data.previousName !== data.name) {
      const clash = await sql`select name from video_models where name = ${data.name}`;
      if (clash.length) throw new Error("Такая модель уже есть");
    }
    if (data.previousName) {
      // A saved key never follows the model to another address: enter it again there.
      const rows = await sql<{ name: string }>`
        update video_models set name = ${data.name}, display_name = ${data.displayName}, protocol = ${data.protocol},
          api_key = case when ${data.apiKey} <> '' then ${data.apiKey} when base_url = ${data.baseUrl} then api_key else '' end,
          base_url = ${data.baseUrl}, premium_only = ${data.premiumOnly}, daily_limit = ${data.dailyLimit}
        where name = ${data.previousName} returning name`;
      if (!rows.length) throw new Error("Модель не найдена");
    } else {
      await sql`insert into video_models (name, display_name, base_url, api_key, protocol, premium_only, daily_limit)
        values (${data.name}, ${data.displayName}, ${data.baseUrl}, ${data.apiKey}, ${data.protocol}, ${data.premiumOnly}, ${data.dailyLimit})`;
    }
    return adminRows();
  });

export const removeVideoModel = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(modelName)
  .handler(async ({ context, data }) => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    await sql`delete from video_models where name = ${data}`;
    return adminRows();
  });
