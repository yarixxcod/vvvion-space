/** Provider formats and input rules of Video Studio. Pure, so the browser, the public API and the tests share it. */
import { presetWords } from "./studio-presets.ts";

export const VIDEO_PROTOCOLS = ["xai", "openai", "ark", "dashscope", "minimax", "kling", "runway", "fal", "replicate", "higgsfield"] as const;
export type VideoProtocol = (typeof VIDEO_PROTOCOLS)[number];
export type VideoStatus = "queued" | "running" | "done" | "failed";
export type VideoAspect = "16:9" | "9:16" | "1:1" | "4:3" | "3:4" | "3:2" | "2:3" | "21:9";
export type VideoResolution = "480p" | "720p" | "1080p" | "4k";
/** create: from words and pictures. edit: change a finished clip. extend: go on after its end. */
export type VideoMode = "create" | "edit" | "extend";
export const ASPECTS: readonly VideoAspect[] = ["16:9", "9:16", "1:1", "4:3", "3:4", "3:2", "2:3", "21:9"];
export const RESOLUTIONS: readonly VideoResolution[] = ["480p", "720p", "1080p", "4k"];

/** What a model can do. An administrator may correct any of it for a model the site does not know. */
export type VideoCaps = {
  seconds: number[]; aspects: VideoAspect[]; resolutions: VideoResolution[];
  first: boolean; last: boolean; /** How many pictures of a face, a thing or a place it takes. */ refs: number;
  edit: boolean; extend: boolean; audio: boolean; negative: boolean; seed: boolean;
  /** The model makes nothing without a picture. */ needsImage: boolean;
};
/** Names of the fields and constants for gateways where every model has its own scheme. */
export type VideoFields = Partial<Record<"prompt" | "first" | "last" | "refs" | "duration" | "aspect" | "resolution" | "negative" | "audio" | "seed", string>> & { durationText?: boolean; extra?: Record<string, unknown> };
export type VideoSpec = { name: string; protocol: VideoProtocol; imageModel?: string; caps?: Partial<VideoCaps> & { fields?: VideoFields } };

export type VideoInput = {
  model: string; prompt: string; seconds: number; aspect: VideoAspect; resolution: VideoResolution;
  mode: VideoMode; /** The first frame: a data URL, or an https address from the public API. */ image: string; last: string; refs: string[];
  /** The clip to change or to go on with. */ source: string;
  negative: string; seed: number | null; audio: boolean; presets: string[];
};
export type VideoModel = { name: string; displayName: string; protocol: VideoProtocol; premiumOnly: boolean; dailyLimit: number; caps: VideoCaps };
export type VideoJob = {
  id: string; model: string; prompt: string; seconds: number; aspect: VideoAspect; resolution: VideoResolution; status: VideoStatus; error: string; createdAt: string;
  mode: VideoMode; presets: string[]; negative: string; seed: number | null; audio: boolean; starred: boolean; sourceId: string | null; board: string; /** Waits for the scene before it. */ waits: boolean; origin: string;
};

export const VIDEO_PROMPT_MAX = 4_000;
export const VIDEO_IMAGE_MAX = 3_000_000;
export const VIDEO_ACTIVE_LIMIT = 3;
export const VIDEO_REFS_MAX = 9;
/** The answer of the helper, one scene in a line, whatever numbers or dashes it put before them. */
export function scenesOf(answer: string): string[] {
  const lines = answer.replace(/<think>[\s\S]*?<\/think>/g, "").split("\n").map((line) => line.replace(/^[\s*#>"«-]+/, "").replace(/^(?:(?:сцена|scene|көрініс)\s*)?\d{1,2}\s*[.):—-]\s*/i, "").replace(/[\s*"»]+$/, "").trim());
  return lines.filter((line) => line.length > 20).slice(0, BOARD_MAX).map((line) => line.slice(0, 1_000));
}
export const BOARD_MAX = 8;

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, index) => from + index);
const COMMON: VideoCaps = { seconds: [5, 10], aspects: ["16:9", "9:16", "1:1"], resolutions: ["720p"], first: true, last: false, refs: 0, edit: false, extend: false, audio: false, negative: false, seed: false, needsImage: false };

/** What the documentation of the gateways says about the models, December 2026. */
function known(protocol: VideoProtocol, name: string): VideoCaps {
  const id = name.toLowerCase();
  switch (protocol) {
    case "xai": {
      const all: VideoAspect[] = ["16:9", "9:16", "1:1", "4:3", "3:4", "3:2", "2:3", "21:9"];
      if (id.includes("lite")) return { ...COMMON, seconds: range(1, 15), aspects: all, resolutions: ["480p", "720p", "1080p"] };
      if (id.includes("1.5")) return { ...COMMON, seconds: range(1, 15), aspects: all, resolutions: ["480p", "720p", "1080p"], last: true, refs: 9 };
      return { ...COMMON, seconds: range(1, 15), aspects: all, resolutions: ["480p", "720p"], refs: 7, edit: true, extend: true };
    }
    case "openai": return { ...COMMON, seconds: [4, 8, 12, 16, 20], aspects: ["16:9", "9:16"], resolutions: id.includes("pro") ? ["720p", "1080p"] : ["720p"], edit: true, extend: true };
    case "ark": {
      const ratio: VideoAspect[] = ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"];
      const old = /seedance-1/.test(id), new2 = /seedance-2-[5-9]/.test(id), light = /flash|fast|mini|lite/.test(id);
      if (old) return { ...COMMON, seconds: range(4, 12), aspects: ratio, resolutions: ["480p", "720p", "1080p"], last: !/fast/.test(id), seed: true };
      return { ...COMMON, seconds: range(4, new2 ? 30 : 15), aspects: ratio, resolutions: light ? ["480p", "720p"] : ["720p", "1080p", "4k"], last: true, refs: 9, edit: true, extend: true, audio: true, seed: true };
    }
    case "dashscope": return { ...COMMON, seconds: range(2, 30), aspects: ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"], resolutions: ["480p", "720p", "1080p"], last: true, refs: 9, edit: true, extend: true, audio: true, seed: true };
    case "minimax": return { ...COMMON, seconds: range(id.includes("max") ? 5 : 4, 15), aspects: ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"], resolutions: /highspeed/.test(id) ? ["720p"] : /lite|max/.test(id) ? ["480p", "720p"] : ["720p", "1080p"], last: true, refs: 9, edit: true, extend: true };
    case "kling": return { ...COMMON, resolutions: ["720p", "1080p"], last: true, audio: true };
    case "runway": return { ...COMMON, seconds: range(2, 10), aspects: ["16:9", "9:16"], resolutions: ["720p"], seed: true };
    case "fal": case "replicate": case "higgsfield": return { ...COMMON, resolutions: ["720p", "1080p"], seed: protocol !== "higgsfield", needsImage: protocol === "higgsfield" && /dop/.test(id) };
  }
}
export function videoCaps(spec: VideoSpec): VideoCaps { const { fields: _fields, ...own } = spec.caps ?? {}; return { ...known(spec.protocol, spec.name), ...own }; }

const PICTURE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/;
function picture(value: unknown, links: boolean): string {
  const text = typeof value === "string" ? value : "";
  if (!text) return "";
  if (links && /^https:\/\/[^\s"'<>]{4,2000}$/.test(text)) return text;
  if (text.length > VIDEO_IMAGE_MAX || !PICTURE.test(text)) throw new Error("Кадр: PNG, JPEG или WebP до 2 МБ");
  return text;
}
/** [links]: the public API may send addresses of pictures instead of the pictures. */
export function videoInput(value: unknown, links = false): VideoInput {
  if (!value || typeof value !== "object") throw new Error("Некорректный запрос");
  const raw = value as Record<string, unknown>;
  const model = typeof raw.model === "string" ? raw.model.trim() : "";
  if (!/^[\w./:-]{1,120}$/.test(model)) throw new Error("Выберите модель");
  const prompt = typeof raw.prompt === "string" ? raw.prompt.trim() : "";
  if (prompt.length < 3) throw new Error("Опишите, что должно быть в видео");
  if (prompt.length > VIDEO_PROMPT_MAX) throw new Error(`Описание длиннее ${VIDEO_PROMPT_MAX} знаков`);
  const { seconds, aspect, resolution } = raw;
  if (typeof seconds !== "number" || typeof aspect !== "string" || typeof resolution !== "string") throw new Error("Некорректные параметры видео");
  const mode: VideoMode = raw.mode === "edit" || raw.mode === "extend" ? raw.mode : "create";
  const source = typeof raw.source === "string" && /^[0-9a-f-]{36}$/.test(raw.source) ? raw.source : "";
  if (mode !== "create" && !source) throw new Error("Выберите готовое видео");
  const refs = Array.isArray(raw.refs) ? raw.refs.slice(0, VIDEO_REFS_MAX).map((item) => picture(item, links)).filter(Boolean) : [];
  const image = picture(raw.image, links), last = picture(raw.last, links);
  if ([image, last, ...refs].reduce((sum, item) => sum + item.length, 0) > VIDEO_IMAGE_MAX * 4) throw new Error("Картинки вместе больше 9 МБ. Уменьшите их");
  const seed = typeof raw.seed === "number" && Number.isInteger(raw.seed) && raw.seed >= 0 && raw.seed <= 2_147_483_647 ? raw.seed : null;
  return {
    model, prompt, seconds, aspect: aspect as VideoAspect, resolution: resolution as VideoResolution, mode, image, last, refs, source, seed,
    negative: typeof raw.negative === "string" ? raw.negative.trim().slice(0, 1_000) : "", audio: raw.audio !== false,
    presets: Array.isArray(raw.presets) ? raw.presets.filter((item): item is string => typeof item === "string" && /^[a-z0-9-]{2,40}$/.test(item)).slice(0, 8) : [],
  };
}

/** The allowed values depend on the model, so they are checked again once it is known. */
export function assertVideoOptions(spec: VideoSpec, input: VideoInput) {
  const caps = videoCaps(spec);
  if (!caps.seconds.includes(input.seconds) || !caps.aspects.includes(input.aspect) || !caps.resolutions.includes(input.resolution))
    throw new Error("Эта модель не поддерживает выбранные параметры");
  if (input.image && !caps.first) throw new Error("Эта модель не берёт картинку первым кадром");
  if (input.last && !caps.last) throw new Error("Эта модель не умеет последний кадр");
  if (input.refs.length > caps.refs) throw new Error(caps.refs ? `Образцов у этой модели: до ${caps.refs}` : "Эта модель не берёт образцы");
  if (input.refs.length && input.last && spec.protocol !== "xai") throw new Error("Образцы и последний кадр у этой модели вместе не работают");
  if (input.refs.length && input.image && spec.protocol !== "xai") throw new Error("Образцы и первый кадр у этой модели вместе не работают");
  if (caps.needsImage && !input.image && input.mode === "create") throw new Error("Этой модели нужна картинка: добавьте первый кадр");
  if (input.mode === "edit" && !caps.edit) throw new Error("Эта модель не меняет готовое видео");
  if (input.mode === "extend" && !caps.extend) throw new Error("Эта модель не продлевает видео");
}

/** The words of the chosen presets stand after the words of the person. */
export function fullPrompt(input: Pick<VideoInput, "prompt" | "presets">): string {
  const words = presetWords(input.presets);
  return words ? `${input.prompt.replace(/[\s.,;]+$/, "")}. ${words}`.slice(0, VIDEO_PROMPT_MAX) : input.prompt;
}

export const VIDEO_BASES: Record<VideoProtocol, string> = {
  xai: "https://api.x.ai/v1", openai: "https://api.openai.com/v1", ark: "https://ark.ap-southeast.bytepluses.com/api/v3",
  dashscope: "https://dashscope-intl.aliyuncs.com/api/v1", minimax: "https://api.minimax.io", kling: "https://api-singapore.klingai.com",
  runway: "https://api.dev.runwayml.com", fal: "https://queue.fal.run", replicate: "https://api.replicate.com/v1", higgsfield: "https://api.higgsfield.ai",
};
export const PROTOCOL_NAMES: Record<VideoProtocol, string> = {
  xai: "xAI: Grok Imagine", openai: "OpenAI-совместимый: Sora", ark: "BytePlus ModelArk: Seedance", dashscope: "Alibaba Model Studio: Wan", minimax: "MiniMax: Hailuo H3",
  kling: "Kling", runway: "Runway", fal: "fal.ai: любая модель", replicate: "Replicate: любая модель", higgsfield: "Higgsfield: любая модель",
};

export function videoEndpoint(base: string, path: string): string {
  const url = new URL(base);
  if (url.protocol !== "https:" || url.username || url.password) throw new Error("Адрес модели видео должен начинаться с https://");
  const [where, query = ""] = path.split("?", 2);
  url.pathname = `${url.pathname.replace(/\/+$/, "").replace(/\/videos(\/generations)?$/, "")}${where}`;
  url.search = query;
  url.hash = "";
  return url.toString();
}

export function videoHeaders(protocol: VideoProtocol, secret: string, submit = false): Record<string, string> {
  return {
    authorization: `${protocol === "fal" || protocol === "higgsfield" ? "Key" : "Bearer"} ${secret}`,
    ...(protocol === "runway" ? { "x-runway-version": "2024-11-06" } : {}),
    ...(protocol === "dashscope" && submit ? { "x-dashscope-async": "enable" } : {}),
  };
}

const RATIO: Record<string, string> = { "16:9": "1280:720", "9:16": "720:1280" };
const upper = (value: VideoResolution) => value === "4k" ? "4K" : value.toUpperCase();
function filePart(data: string) {
  const [head, body] = data.split(",", 2);
  const mime = /^data:([^;]+)/.exec(head)?.[1] ?? "image/jpeg";
  return new File([Uint8Array.from(atob(body), (char) => char.charCodeAt(0))], `frame.${mime.split("/")[1]}`, { type: mime });
}

/** What the source of an edit or an extension is for the gateway: its own id of the clip, and an address the clip can be read by. */
export type VideoSource = { remoteId: string; url: string };

export function videoRequest(spec: VideoSpec, input: VideoInput, source?: VideoSource): { path: string; body: string | FormData } {
  const prompt = fullPrompt(input), { protocol } = spec, caps = videoCaps(spec);
  const model = (input.image || input.last || input.refs.length) && spec.imageModel ? spec.imageModel : spec.name;
  const json = (path: string, body: unknown) => ({ path, body: JSON.stringify(body) });
  if (input.mode !== "create" && !source) throw new Error("Исходное видео недоступно");
  switch (protocol) {
    case "xai": {
      if (input.mode === "edit") return json("/videos/edits", { model, prompt, video: { url: source!.url } });
      if (input.mode === "extend") return json("/videos/extensions", { model, prompt, duration: Math.min(10, Math.max(2, input.seconds)), video: { url: source!.url } });
      const pinned = Boolean(input.last || input.refs.length);
      return json("/videos/generations", {
        model, prompt, duration: input.seconds, resolution: input.resolution,
        ...(input.image ? { image: { url: input.image } } : {}), ...(input.last ? { last_frame: { url: input.last } } : {}),
        ...(input.refs.length ? { reference_images: input.refs.map((url) => ({ url })) } : {}),
        // With a first frame alone the clip keeps the proportions of the picture.
        ...(!input.image || pinned ? { aspect_ratio: input.aspect } : {}),
      });
    }
    case "openai": {
      if (input.mode === "edit") return json("/videos/edits", { prompt, video: { id: source!.remoteId } });
      if (input.mode === "extend") return json("/videos/extensions", { prompt, seconds: String(input.seconds), video: { id: source!.remoteId } });
      const body = new FormData(), tall = input.aspect === "9:16", big = input.resolution === "1080p";
      body.set("model", model);
      body.set("prompt", prompt);
      body.set("seconds", String(input.seconds));
      body.set("size", big ? (tall ? "1080x1920" : "1920x1080") : tall ? "720x1280" : "1280x720");
      if (input.image) body.set("input_reference", filePart(input.image));
      return { path: "/videos", body };
    }
    case "ark": {
      const content: unknown[] = [{ type: "text", text: input.mode === "extend" ? `Extend Video 1: ${prompt}` : input.mode === "edit" ? `Edit Video 1: ${prompt}` : prompt }];
      if (source) content.push({ type: "video_url", video_url: { url: source.url }, role: "reference_video" });
      if (input.image) content.push({ type: "image_url", image_url: { url: input.image }, role: "first_frame" });
      if (input.last) content.push({ type: "image_url", image_url: { url: input.last }, role: "last_frame" });
      for (const url of input.refs) content.push({ type: "image_url", image_url: { url }, role: "reference_image" });
      // A frame or a source decides the proportions itself; an edited clip keeps its length.
      return json("/contents/generations/tasks", {
        model, content, resolution: input.resolution, ratio: source || input.image || input.last ? "adaptive" : input.aspect, duration: input.mode === "edit" ? -1 : input.seconds,
        watermark: false, ...(caps.audio ? { generate_audio: input.audio } : {}), ...(input.seed !== null ? { seed: input.seed } : {}),
      });
    }
    case "dashscope": {
      const media: unknown[] = [];
      if (source) media.push({ type: "reference_video", url: source.url });
      if (input.image) media.push({ type: "first_frame", url: input.image });
      if (input.last) media.push({ type: "last_frame", url: input.last });
      for (const url of input.refs) media.push({ type: "reference_image", url });
      const text = input.mode === "extend" ? `Continue Video 1: ${prompt}` : input.mode === "edit" ? `Edit Video 1: ${prompt}` : prompt;
      return json("/services/aigc/video-generation/video-synthesis", {
        model, input: { prompt: text, ...(media.length ? { media } : {}) },
        parameters: { resolution: upper(input.resolution), ratio: source || input.image || input.last ? "adaptive" : input.aspect, duration: input.mode === "edit" ? -1 : input.seconds, audio: input.audio, watermark: false, ...(input.seed !== null ? { seed: input.seed } : {}) },
      });
    }
    case "minimax": {
      const content: unknown[] = [{ type: "text", text: input.mode === "extend" ? `Continue Video 1: ${prompt}` : input.mode === "edit" ? `Edit Video 1: ${prompt}` : prompt }];
      if (source) content.push({ type: "video_url", video_url: { url: source.url }, role: "reference_video" });
      if (input.image) content.push({ type: "image_url", image_url: { url: input.image }, role: "first_frame" });
      if (input.last) content.push({ type: "image_url", image_url: { url: input.last }, role: "last_frame" });
      for (const url of input.refs) content.push({ type: "image_url", image_url: { url }, role: "reference_image" });
      return json("/v2/video_generation", { model, content, duration: input.seconds, resolution: input.resolution === "480p" ? "480P" : input.resolution === "720p" ? "768P" : "2K", ratio: input.aspect });
    }
    case "kling": {
      const pictures = Boolean(input.image || input.last);
      return json(`/${pictures ? "image" : "text"}-to-video/${encodeURIComponent(model)}`, {
        contents: [{ type: "prompt", text: prompt }, ...(input.image ? [{ type: "first_frame", url: input.image }] : []), ...(input.last ? [{ type: "last_frame", url: input.last }] : [])],
        settings: { audio: input.audio ? "native" : "off", resolution: input.resolution, duration: input.seconds, ...(pictures ? {} : { aspect_ratio: input.aspect }) },
        options: { watermark_info: { enabled: false } },
      });
    }
    case "runway": return json(input.image ? "/v1/image_to_video" : "/v1/text_to_video", {
      model, promptText: prompt.slice(0, 1_000), ratio: RATIO[input.aspect], duration: input.seconds, ...(input.image ? { promptImage: input.image } : {}), ...(input.seed !== null ? { seed: input.seed } : {}),
    });
    case "fal": case "replicate": case "higgsfield": {
      const fields = spec.caps?.fields ?? {};
      const body: Record<string, unknown> = { [fields.prompt ?? "prompt"]: prompt, [fields.duration ?? "duration"]: fields.durationText ? String(input.seconds) : input.seconds, [fields.aspect ?? "aspect_ratio"]: input.aspect, [fields.resolution ?? "resolution"]: input.resolution };
      if (input.image) body[fields.first ?? (protocol === "replicate" ? "image" : "image_url")] = input.image;
      if (input.last) body[fields.last ?? (protocol === "replicate" ? "last_frame" : "end_image_url")] = input.last;
      if (input.refs.length) body[fields.refs ?? "reference_image_urls"] = input.refs;
      if (caps.negative && input.negative) body[fields.negative ?? "negative_prompt"] = input.negative;
      if (caps.audio) body[fields.audio ?? "generate_audio"] = input.audio;
      if (caps.seed && input.seed !== null) body[fields.seed ?? "seed"] = input.seed;
      Object.assign(body, fields.extra);
      // An empty name of a field in the settings: this model has no such field.
      delete body[""];
      const path = model.split("/").map(encodeURIComponent).join("/");
      return protocol === "replicate" ? json(`/models/${path}/predictions`, { input: body }) : json(`/${path}`, body);
    }
  }
}

type Row = Record<string, unknown>;
const row = (value: unknown): Row => (value && typeof value === "object" && !Array.isArray(value) ? value as Row : {});
const first = (value: unknown): unknown => (Array.isArray(value) ? value[0] : value);

/** The number of the job and the addresses it is asked by, if the gateway names them. */
export function remoteVideo(payload: unknown): { id: string; poll: string; result: string } {
  const top = row(payload), data = row(first(top.data)), output = row(top.output), task = row(top.task);
  const id = [top.request_id, top.task_id, top.id, data.id, data.task_id, output.task_id, task.id].find((item) => typeof item === "string" || typeof item === "number");
  // Alibaba and Kling name their own request beside the task: the task is what is asked for later.
  const better = output.task_id ?? data.id ?? data.task_id;
  const text = String(better ?? id ?? "");
  const link = (value: unknown) => (typeof value === "string" && value.startsWith("https://") ? value : "");
  return { id: /^[\w.:-]{1,200}$/.test(text) ? text : "", poll: link(top.status_url) || link(row(top.urls).get), result: link(top.response_url) };
}
export const remoteVideoId = (payload: unknown) => remoteVideo(payload).id;

export function pollPath(protocol: VideoProtocol, id: string): string {
  const key = encodeURIComponent(id);
  switch (protocol) {
    case "ark": return `/contents/generations/tasks/${key}`;
    case "dashscope": return `/tasks/${key}`;
    case "minimax": return `/v2/query/video_generation/${key}`;
    case "kling": return `/tasks?task_ids=${key}`;
    case "runway": return `/v1/tasks/${key}`;
    case "replicate": return `/predictions/${key}`;
    case "higgsfield": return `/requests/${key}/status`;
    default: return `/videos/${key}`;
  }
}

export function providerError(payload: unknown): string {
  const top = row(payload), output = row(top.output), task = row(top.task), data = row(first(top.data));
  const detail = Array.isArray(top.detail) ? row(top.detail[0]).msg : top.detail;
  for (const value of [top.error, task.error, output.error, data.error, top.failure, output.message, data.message, detail, top.message]) {
    const text = typeof value === "string" ? value : row(value).message;
    if (typeof text === "string" && text.trim()) return text.replace(/\b(sk|xai|r8|key)[-_][\w-]{6,}/gi, "").replace(/(Bearer|Key)\s+[\w:.-]{12,}/g, "").replace(/\s+/g, " ").trim().slice(0, 200);
  }
  return "";
}

export function readVideoStatus(payload: unknown): { status: "running" | "done" | "failed"; url: string; error: string } {
  const top = row(payload), output = row(top.output), task = row(top.task), data = row(first(top.data)), video = row(top.video);
  const content = row(top.content), inner = row(task.content), made = row(first(data.outputs)), listed = row(first(top.videos));
  const url = [video.url, content.video_url, inner.url, output.video_url, made.url, listed.url, first(top.output), output.url, top.url, top.video_url]
    .find((item): item is string => typeof item === "string" && item.startsWith("https://")) ?? "";
  const word = [top.status, output.task_status, task.status, data.status].find((item): item is string => typeof item === "string");
  const state = word?.toLowerCase() ?? "";
  const broken = typeof top.error === "string" && top.error || top.error_type;
  if (/^(failed|error|expired|cancell?ed|rejected|nsfw|unknown)$/.test(state) || (state === "completed" && broken)) return { status: "failed", url: "", error: state === "nsfw" ? "Модель остановила видео: сработала проверка содержания" : providerError(payload) };
  if (/^(done|completed|succeeded|succeed|success)$/.test(state) || (!state && url)) return { status: "done", url, error: "" };
  return { status: "running", url: "", error: "" };
}
