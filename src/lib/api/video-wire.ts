/** The public shape of videos: many clients name the same thing differently, so every common name is understood. Pure. */
import { ASPECTS, RESOLUTIONS, videoInput, type VideoAspect, type VideoCaps, type VideoInput, type VideoJob, type VideoMode, type VideoResolution } from "../social/studio-core.ts";

type Raw = Record<string, unknown>;
export const videoId = (value: unknown): string => {
  const text = typeof value === "string" ? value.trim().replace(/^video_/, "") : "";
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(text) ? text : "";
};
const first = (raw: Raw, ...names: string[]) => { for (const name of names) if (raw[name] !== undefined && raw[name] !== null && raw[name] !== "") return raw[name]; return undefined; };
/** A picture: an address, a data URL or an object with one of them inside. */
function link(value: unknown): unknown {
  if (Array.isArray(value)) return link(value[0]);
  if (!value || typeof value !== "object") return value;
  return link(first(value as Raw, "url", "image_url", "uri", "data"));
}
const nearest = (list: readonly number[], want: number) => list.reduce((best, item) => (Math.abs(item - want) < Math.abs(best - want) ? item : best), list[0]);

const SIDES: Record<VideoResolution, number> = { "480p": 480, "720p": 720, "1080p": 1080, "4k": 2160 };
export function readSize(size: unknown): { aspect: VideoAspect; resolution: VideoResolution } | null {
  const match = typeof size === "string" ? /^(\d{3,4})\s*[x*×]\s*(\d{3,4})$/i.exec(size.trim()) : null;
  if (!match) return null;
  const width = Number(match[1]), height = Number(match[2]), ratio = width / height, short = Math.min(width, height);
  const apart = (item: VideoAspect) => { const [w, h] = item.split(":").map(Number); return Math.abs(Math.log(w / h / ratio)); };
  return {
    aspect: ASPECTS.reduce((best, item) => (apart(item) < apart(best) ? item : best), ASPECTS[0]),
    resolution: RESOLUTIONS.reduce((best, item) => (Math.abs(SIDES[item] - short) < Math.abs(SIDES[best] - short) ? item : best), RESOLUTIONS[0]),
  };
}
export function sizeOf(aspect: VideoAspect, resolution: VideoResolution): string {
  const [w, h] = aspect.split(":").map(Number), side = SIDES[resolution], even = (n: number) => Math.round(n / 2) * 2;
  return w >= h ? `${even((side * w) / h)}x${side}` : `${side}x${even((side * h) / w)}`;
}

/** Which clip an edit, a remix or an extension is about. */
export const sourceId = (raw: Raw): string => { const from = first(raw, "video", "video_id", "source", "input_video", "remix_video_id"); return videoId(from && typeof from === "object" ? (from as Raw).id : from); };

export function apiVideoInput(value: unknown, caps: VideoCaps, mode: VideoMode = "create", source = ""): VideoInput {
  const raw = (value && typeof value === "object" && !Array.isArray(value) ? value : {}) as Raw;
  const size = readSize(raw.size), length = first(raw, "seconds", "duration", "duration_seconds");
  const seconds = length === undefined ? nearest(caps.seconds, 5) : Number(length);
  const shape = first(raw, "aspect_ratio", "aspect", "ratio") ?? size?.aspect, sharp = first(raw, "resolution", "quality") ?? size?.resolution;
  const refs = first(raw, "reference_images", "references", "reference_image_urls", "subject_reference", "refs");
  const camera = first(raw, "presets", "preset", "camera", "motion"), seed = first(raw, "seed"), sound = first(raw, "audio", "generate_audio", "sound", "with_audio");
  return videoInput({
    model: raw.model, prompt: first(raw, "prompt", "text", "input"), mode, source, seconds,
    aspect: shape ?? (caps.aspects.includes("16:9") ? "16:9" : caps.aspects[0]),
    resolution: typeof sharp === "string" ? sharp.toLowerCase() : caps.resolutions.includes("720p") ? "720p" : caps.resolutions[0],
    image: link(first(raw, "input_reference", "image", "image_url", "first_frame", "first_frame_image", "first_frame_url", "start_image", "start_frame", "img_url")),
    last: link(first(raw, "last_frame", "last_frame_image", "last_frame_url", "end_image", "end_frame", "tail_image", "image_tail")),
    refs: (Array.isArray(refs) ? refs : refs === undefined ? [] : [refs]).map(link),
    negative: first(raw, "negative_prompt", "negative"), seed: seed === undefined ? null : Number(seed), audio: sound !== false && sound !== "false" && sound !== "off",
    presets: Array.isArray(camera) ? camera : typeof camera === "string" ? camera.split(",").map((item) => item.trim()) : [],
  }, true);
}

const STATE = { queued: "queued", running: "in_progress", done: "completed", failed: "failed" } as const;
/** The object of OpenAI with a few fields more. [url]: a link that works without the key for two hours. */
export function videoObject(job: VideoJob, url: string, now = Date.now()) {
  const created = Math.floor(Date.parse(job.createdAt) / 1000) || 0, age = Math.max(0, now / 1000 - created);
  const status = STATE[job.status];
  return {
    id: `video_${job.id}`, object: "video" as const, model: job.model, status,
    // The gateways do not tell the share that is ready, so this is an estimate by time.
    progress: status === "completed" ? 100 : status === "in_progress" ? Math.min(95, Math.max(1, Math.round((1 - Math.exp(-age / 90)) * 100))) : 0,
    created_at: created, prompt: job.prompt, seconds: String(job.seconds), size: sizeOf(job.aspect, job.resolution), aspect_ratio: job.aspect, resolution: job.resolution,
    mode: job.mode, remixed_from_video_id: job.sourceId ? `video_${job.sourceId}` : null, storyboard: job.board || null, url: status === "completed" ? url : null,
    error: status === "failed" ? { code: "video_generation_failed", message: job.error || "The video was not made." } : null,
  };
}
