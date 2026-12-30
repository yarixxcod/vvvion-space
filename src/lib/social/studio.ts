import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql } from "@/lib/db";
import { assertActive, assertAdmin } from "@/lib/social/access";
import { isPremium } from "@/lib/social/premium";
import { ASPECTS, BOARD_MAX, RESOLUTIONS, VIDEO_BASES, VIDEO_PROTOCOLS, videoCaps, videoEndpoint, videoInput, type VideoCaps, type VideoFields, type VideoInput, type VideoJob, type VideoModel, type VideoProtocol } from "./studio-core";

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

const videoId = (value: unknown) => {
  if (typeof value !== "string" || !/^[0-9a-f-]{36}$/.test(value)) throw new Error("Видео не найдено");
  return value;
};

/** Several scenes made one after another. */
export const startBoard = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((value: unknown): { base: VideoInput; scenes: string[]; linked: boolean } => boardInput(value))
  .handler(async ({ context, data }) => {
    const { createBoard } = await import("./studio.server");
    return createBoard(context.userId, data.base, data.scenes, data.linked);
  });
export function boardInput(value: unknown) {
  const raw = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const scenes = Array.isArray(raw.scenes) ? raw.scenes.filter((item): item is string => typeof item === "string").map((item) => item.trim().slice(0, 4_000)).filter((item) => item.length >= 3).slice(0, BOARD_MAX) : [];
  if (scenes.length < 2) throw new Error("В раскадровке нужны хотя бы две сцены");
  return { base: videoInput({ ...(raw.base as object), prompt: scenes[0] }), scenes, linked: raw.linked === true };
}

export const removeVideo = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(videoId)
  .handler(async ({ context, data }) => {
    const { deleteVideoJob } = await import("./studio.server");
    await deleteVideoJob(context.userId, data);
    return { ok: true };
  });

export const starVideoJob = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((value: unknown) => { const raw = (value ?? {}) as Record<string, unknown>; return { id: videoId(raw.id), on: raw.on === true }; })
  .handler(async ({ context, data }) => {
    const { starVideo } = await import("./studio.server");
    await starVideo(context.userId, data.id, data.on);
    return { ok: true };
  });

/** The picture a clip ends with: the next one begins with it. */
export const takeLastFrame = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(videoId)
  .handler(async ({ context, data }) => {
    const { videoLastFrame } = await import("./studio.server");
    return { image: await videoLastFrame(context.userId, data) };
  });

export const joinVideoJobs = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((value: unknown) => { if (!Array.isArray(value)) throw new Error("Выберите видео"); return value.slice(0, 12).map(videoId); })
  .handler(async ({ context, data }) => {
    const { joinVideos } = await import("./studio.server");
    return joinVideos(context.userId, data);
  });

export const improveVideoPrompt = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((value: unknown) => { const text = typeof value === "string" ? value.trim() : ""; if (text.length < 3) throw new Error("Сначала напишите идею"); return text.slice(0, 2_000); })
  .handler(async ({ context, data }) => {
    const { improvePrompt } = await import("./studio.server");
    return { text: await improvePrompt(context.userId, data) };
  });

export const splitVideoIdea = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((value: unknown) => { const text = typeof value === "string" ? value.trim() : ""; if (text.length < 10) throw new Error("Расскажите историю хотя бы одним предложением"); return text.slice(0, 2_000); })
  .handler(async ({ context, data }) => {
    const { splitIdea } = await import("./studio.server");
    return { scenes: await splitIdea(context.userId, data) };
  });

type OwnCaps = Partial<VideoCaps> & { fields?: VideoFields };
export type AdminVideoModel = VideoModel & { baseUrl: string; hasKey: boolean; imageModel: string; own: string; enabled: boolean };
export type AdminVideoInput = {
  name: string; previousName: string; displayName: string; baseUrl: string; apiKey: string;
  protocol: VideoProtocol; premiumOnly: boolean; dailyLimit: number; imageModel: string; /** Corrections of what the model can do, as JSON. */ own: string; enabled: boolean;
};

function modelName(value: unknown): string {
  const name = typeof value === "string" ? value.trim() : "";
  if (!/^[\w./:-]{1,120}$/.test(name)) throw new Error("Имя модели: латиница, цифры и . _ : / -");
  return name;
}

/** What an administrator wrote about the model. Only what the site knows how to use goes further. */
function ownCaps(value: unknown): OwnCaps {
  if (typeof value !== "string" || !value.trim()) return {};
  let raw: Record<string, unknown>;
  try { raw = JSON.parse(value) as Record<string, unknown>; } catch { throw new Error("Возможности модели: это не похоже на JSON"); }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Возможности модели: нужен объект JSON");
  const out: OwnCaps = {};
  const list = <T,>(name: string, fits: (item: unknown) => item is T): T[] | undefined => {
    if (raw[name] === undefined) return undefined;
    const items = Array.isArray(raw[name]) ? (raw[name] as unknown[]).filter(fits) : [];
    if (!items.length) throw new Error(`Возможности модели: проверьте «${name}»`);
    return items.slice(0, 40);
  };
  const seconds = list("seconds", (item): item is number => typeof item === "number" && Number.isInteger(item) && item > 0 && item <= 120);
  const aspects = list("aspects", (item): item is VideoCaps["aspects"][number] => ASPECTS.some((known) => known === item));
  const resolutions = list("resolutions", (item): item is VideoCaps["resolutions"][number] => RESOLUTIONS.some((known) => known === item));
  if (seconds) out.seconds = seconds;
  if (aspects) out.aspects = aspects;
  if (resolutions) out.resolutions = resolutions;
  for (const name of ["first", "last", "edit", "extend", "audio", "negative", "seed", "needsImage"] as const) if (typeof raw[name] === "boolean") out[name] = raw[name];
  if (typeof raw.refs === "number" && Number.isInteger(raw.refs) && raw.refs >= 0 && raw.refs <= 9) out.refs = raw.refs;
  if (raw.fields && typeof raw.fields === "object" && !Array.isArray(raw.fields)) {
    const from = raw.fields as Record<string, unknown>, fields: VideoFields = {};
    for (const name of ["prompt", "first", "last", "refs", "duration", "aspect", "resolution", "negative", "audio", "seed"] as const) if (typeof from[name] === "string" && /^\w{0,60}$/.test(from[name])) fields[name] = from[name];
    if (from.durationText === true) fields.durationText = true;
    if (from.extra && typeof from.extra === "object" && !Array.isArray(from.extra)) fields.extra = JSON.parse(JSON.stringify(from.extra)) as Record<string, unknown>;
    out.fields = fields;
  }
  return out;
}

function adminInput(value: unknown): AdminVideoInput {
  if (!value || typeof value !== "object") throw new Error("Некорректная модель");
  const raw = value as Record<string, unknown>;
  const name = modelName(raw.name);
  const protocol = VIDEO_PROTOCOLS.find((item) => item === raw.protocol) ?? "xai";
  const baseUrl = (typeof raw.baseUrl === "string" ? raw.baseUrl.trim().slice(0, 300) : "") || VIDEO_BASES[protocol];
  videoEndpoint(baseUrl, "/videos");
  const apiKey = typeof raw.apiKey === "string" ? raw.apiKey.trim().slice(0, 400) : "";
  if (/\s/.test(apiKey)) throw new Error("Ключ не должен содержать пробелы и переносы");
  const dailyLimit = Number(raw.dailyLimit);
  if (!Number.isInteger(dailyLimit) || dailyLimit < 1 || dailyLimit > 100) throw new Error("Лимит в сутки: от 1 до 100");
  return {
    name, protocol, baseUrl, apiKey, dailyLimit,
    previousName: raw.previousName ? modelName(raw.previousName) : "",
    displayName: (typeof raw.displayName === "string" ? raw.displayName.trim().slice(0, 48) : "") || name,
    premiumOnly: raw.premiumOnly !== false, enabled: raw.enabled !== false,
    imageModel: raw.imageModel ? modelName(raw.imageModel) : "", own: JSON.stringify(ownCaps(raw.own)),
  };
}

async function adminRows(): Promise<AdminVideoModel[]> {
  const sql = await getSql();
  const rows = await sql<{ name: string; display_name: string; base_url: string; has_key: boolean; protocol: VideoProtocol; premium_only: boolean; daily_limit: number; image_model: string; caps: OwnCaps | null; enabled: boolean }>`
    select name, display_name, base_url, btrim(api_key) <> '' as has_key, protocol, premium_only, daily_limit, image_model, caps, enabled from video_models order by created_at, name`;
  return rows.map((row) => ({
    name: row.name, displayName: row.display_name || row.name, baseUrl: row.base_url, hasKey: row.has_key,
    protocol: row.protocol, premiumOnly: row.premium_only, dailyLimit: row.daily_limit, imageModel: row.image_model, enabled: row.enabled,
    own: row.caps && Object.keys(row.caps).length ? JSON.stringify(row.caps, null, 2) : "", caps: videoCaps({ name: row.name, protocol: row.protocol, caps: row.caps ?? {} }),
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
          base_url = ${data.baseUrl}, premium_only = ${data.premiumOnly}, daily_limit = ${data.dailyLimit},
          image_model = ${data.imageModel}, caps = ${data.own}::jsonb, enabled = ${data.enabled}
        where name = ${data.previousName} returning name`;
      if (!rows.length) throw new Error("Модель не найдена");
    } else {
      await sql`insert into video_models (name, display_name, base_url, api_key, protocol, premium_only, daily_limit, image_model, caps, enabled)
        values (${data.name}, ${data.displayName}, ${data.baseUrl}, ${data.apiKey}, ${data.protocol}, ${data.premiumOnly}, ${data.dailyLimit}, ${data.imageModel}, ${data.own}::jsonb, ${data.enabled})`;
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
