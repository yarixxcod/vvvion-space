/** Provider formats and input rules of Studio. Pure, so the browser and tests share it. */
export type VideoProtocol = "xai" | "openai";
export type VideoStatus = "queued" | "running" | "done" | "failed";
export type VideoAspect = "16:9" | "9:16" | "1:1";
export type VideoResolution = "480p" | "720p";
export type VideoInput = {
  model: string;
  prompt: string;
  seconds: number;
  aspect: VideoAspect;
  resolution: VideoResolution;
  image: string;
};
export type VideoModel = {
  name: string;
  displayName: string;
  protocol: VideoProtocol;
  premiumOnly: boolean;
  dailyLimit: number;
};
export type VideoJob = {
  id: string;
  model: string;
  prompt: string;
  seconds: number;
  aspect: VideoAspect;
  resolution: VideoResolution;
  status: VideoStatus;
  error: string;
  createdAt: string;
};

export const VIDEO_PROMPT_MAX = 2_000;
export const VIDEO_IMAGE_MAX = 3_000_000;
export const VIDEO_ACTIVE_LIMIT = 2;

export function videoOptions(protocol: VideoProtocol): { seconds: number[]; aspects: VideoAspect[]; resolutions: VideoResolution[] } {
  return protocol === "openai"
    ? { seconds: [4, 8, 12], aspects: ["16:9", "9:16"], resolutions: ["720p"] }
    : { seconds: [5, 8, 10, 15], aspects: ["16:9", "9:16", "1:1"], resolutions: ["480p", "720p"] };
}

export function videoInput(value: unknown): VideoInput {
  if (!value || typeof value !== "object") throw new Error("Некорректный запрос");
  const raw = value as Record<string, unknown>;
  const model = typeof raw.model === "string" ? raw.model.trim() : "";
  if (!/^[\w./:-]{1,80}$/.test(model)) throw new Error("Выберите модель");
  const prompt = typeof raw.prompt === "string" ? raw.prompt.trim() : "";
  if (prompt.length < 3) throw new Error("Опишите, что должно быть в видео");
  if (prompt.length > VIDEO_PROMPT_MAX) throw new Error(`Описание длиннее ${VIDEO_PROMPT_MAX} знаков`);
  const image = typeof raw.image === "string" ? raw.image : "";
  if (image && (image.length > VIDEO_IMAGE_MAX || !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(image)))
    throw new Error("Кадр: PNG, JPEG или WebP до 2 МБ");
  const { seconds, aspect, resolution } = raw;
  if (typeof seconds !== "number" || typeof aspect !== "string" || typeof resolution !== "string") throw new Error("Некорректные параметры видео");
  return { model, prompt, seconds, aspect: aspect as VideoAspect, resolution: resolution as VideoResolution, image };
}

/** The allowed values depend on the model, so they are checked again once it is known. */
export function assertVideoOptions(protocol: VideoProtocol, input: VideoInput) {
  const options = videoOptions(protocol);
  if (!options.seconds.includes(input.seconds) || !options.aspects.includes(input.aspect) || !options.resolutions.includes(input.resolution))
    throw new Error("Эта модель не поддерживает выбранные параметры");
}

export function videoEndpoint(base: string, path: string): string {
  const url = new URL(base);
  if (url.protocol !== "https:" || url.username || url.password) throw new Error("Адрес модели видео должен начинаться с https://");
  url.pathname = `${url.pathname.replace(/\/+$/, "").replace(/\/videos(\/generations)?$/, "")}${path}`;
  url.search = "";
  url.hash = "";
  return url.toString();
}

export function videoRequest(protocol: VideoProtocol, input: VideoInput): { path: string; body: string | FormData } {
  if (protocol === "xai") {
    return {
      path: "/videos/generations",
      body: JSON.stringify({
        model: input.model,
        prompt: input.prompt,
        duration: input.seconds,
        resolution: input.resolution,
        // With a first frame the clip keeps the proportions of the picture.
        ...(input.image ? { image: { url: input.image } } : { aspect_ratio: input.aspect }),
      }),
    };
  }
  const body = new FormData();
  body.set("model", input.model);
  body.set("prompt", input.prompt);
  body.set("seconds", String(input.seconds));
  body.set("size", input.aspect === "9:16" ? "720x1280" : "1280x720");
  if (input.image) {
    const [head, data] = input.image.split(",", 2);
    const mime = /^data:([^;]+)/.exec(head)?.[1] ?? "image/jpeg";
    body.set("input_reference", new File([Uint8Array.from(atob(data), (char) => char.charCodeAt(0))], `frame.${mime.split("/")[1]}`, { type: mime }));
  }
  return { path: "/videos", body };
}

export function remoteVideoId(payload: unknown): string {
  if (!payload || typeof payload !== "object") return "";
  const row = payload as Record<string, unknown>;
  const id = row.request_id ?? row.id;
  return typeof id === "string" && /^[\w.:-]{1,200}$/.test(id) ? id : "";
}

export function providerError(payload: unknown): string {
  if (!payload || typeof payload !== "object") return "";
  const row = payload as { error?: unknown; message?: unknown };
  const nested = row.error && typeof row.error === "object" ? (row.error as { message?: unknown }).message : row.error;
  const text = typeof nested === "string" ? nested : typeof row.message === "string" ? row.message : "";
  return text.replace(/\b(sk|xai)-[\w-]{6,}/g, "").replace(/Bearer\s+\S+/gi, "").replace(/\s+/g, " ").trim().slice(0, 200);
}

export function readVideoStatus(payload: unknown): { status: "running" | "done" | "failed"; url: string; error: string } {
  const row = (payload && typeof payload === "object" ? payload : {}) as Record<string, unknown>;
  const video = (row.video && typeof row.video === "object" ? row.video : {}) as Record<string, unknown>;
  const url = [video.url, row.url, row.video_url].find((item): item is string => typeof item === "string" && item.startsWith("https://")) ?? "";
  const state = typeof row.status === "string" ? row.status.toLowerCase() : "";
  if (/^(failed|error|expired|cancell?ed|rejected)$/.test(state)) return { status: "failed", url: "", error: providerError(payload) };
  if (/^(done|completed|succeeded|success)$/.test(state) || (!state && url)) return { status: "done", url, error: "" };
  return { status: "running", url: "", error: "" };
}
