/** What the downloader says and what a person sees of it. Pure: no files, no processes. */
export type GrabKind = "video" | "audio" | "photo";
export type GrabOption = { id: string; kind: GrabKind; label: string; hint: string; bytes: number };
export type GrabLook = { look: string; site: string; siteName: string; url: string; title: string; author: string; seconds: number; cover: string; count: number; options: GrabOption[] };
export type GrabFile = { name: string; bytes: number; mime: string; kind: GrabKind; url: string };
export type GrabTask = { task: string; state: "wait" | "load" | "join" | "done" | "error"; pct: number; loaded: number; total: number; speed: number; title: string; error: string; files: GrabFile[]; until: number };

export const GRAB_LIMIT = 700 * 1024 * 1024;
const HEIGHTS = [2160, 1440, 1080, 720, 480, 360, 240];

type Format = { vcodec?: string; acodec?: string; height?: number | null; width?: number | null; filesize?: number | null; filesize_approx?: number | null; tbr?: number | null; abr?: number | null; ext?: string };
export type ToolInfo = {
  _type?: string; title?: string; description?: string; uploader?: string; channel?: string; creator?: string; artist?: string; duration?: number | null; thumbnail?: string; thumbnails?: { url?: string; width?: number }[];
  is_live?: boolean; live_status?: string; formats?: Format[]; entries?: (ToolInfo | null)[]; webpage_url?: string; vcodec?: string;
};

const has = (codec: string | undefined) => Boolean(codec && codec !== "none");
/** An unknown codec on a format with a size of a picture is still a video. */
const isVideo = (one: Format) => has(one.vcodec) || one.vcodec === undefined && Boolean(one.height);
const size = (one: Format, seconds: number) => one.filesize || one.filesize_approx || (one.tbr && seconds ? Math.round(one.tbr * 125 * seconds) : 0);
/** The short side: a vertical clip of 1080×1920 is "1080p" for everyone. */
const side = (one: Format) => Math.min(one.height || 0, one.width || one.height || 0);

export function optionsOf(info: ToolInfo): GrabOption[] {
  const items = (info.entries ?? [info]).filter((one): one is ToolInfo => Boolean(one)), options: GrabOption[] = [];
  const all = items.map((one) => ({ seconds: one.duration || 0, formats: (one.formats ?? []).filter((row) => row.ext !== "mhtml") }));
  const sound = all.map(({ seconds, formats }) => Math.max(0, ...formats.filter((one) => !isVideo(one) && has(one.acodec)).map((one) => size(one, seconds))));
  const sides = new Set(all.flatMap(({ formats }) => formats.filter(isVideo).map(side))), top = Math.max(0, ...sides);
  if (top > 0 || all.some(({ formats }) => formats.some(isVideo))) {
    const steps = HEIGHTS.filter((step) => [...sides].some((one) => one <= step * 1.1 && one > step * 0.75));
    for (const step of steps.length ? steps : [0]) {
      const bytes = all.reduce((sum, { seconds, formats }, at) => {
        const fit = formats.filter((one) => isVideo(one) && (!step || side(one) <= step * 1.1)).sort((a, b) => side(b) - side(a));
        const best = fit.filter((one) => side(one) === side(fit[0]!)), whole = best.find((one) => has(one.acodec)), one = best.find((row) => row.vcodec?.startsWith("avc")) ?? best[0];
        return sum + (whole ? size(whole, seconds) : one ? size(one, seconds) + sound[at]! : 0);
      }, 0);
      options.push({ id: step ? String(step) : "best", kind: "video", label: step ? `${step}p` : "Видео", hint: step >= 2160 ? "4K" : step >= 1440 ? "2K" : step >= 1080 ? "Full HD" : step >= 720 ? "HD" : "", bytes });
    }
  }
  if (all.some(({ formats }) => formats.some((one) => has(one.acodec) || one.acodec === undefined))) {
    const seconds = all.reduce((sum, one) => sum + one.seconds, 0);
    options.push({ id: "mp3", kind: "audio", label: "MP3", hint: "играет везде", bytes: Math.round(seconds * 24_000) });
    options.push({ id: "m4a", kind: "audio", label: "M4A", hint: "без пережатия", bytes: sound.reduce((sum, one) => sum + one, 0) });
  }
  return options;
}

export function titleOf(info: ToolInfo): string {
  const text = (info.title || info.entries?.find(Boolean)?.title || info.description || "Файл").replace(/[\p{Cc}\p{Cf}]/gu, " ").replace(/\s+/g, " ").trim();
  return text.slice(0, 200) || "Файл";
}
export const authorOf = (info: ToolInfo): string => (info.artist || info.uploader || info.channel || info.creator || info.entries?.find(Boolean)?.uploader || "").replace(/\s+/g, " ").trim().slice(0, 100);
export function coverOf(info: ToolInfo): string {
  const one = info.thumbnail || info.thumbnails?.at(-1)?.url || info.entries?.find(Boolean)?.thumbnail || "";
  return /^https?:\/\//.test(one) ? one.replace(/^http:/, "https:") : "";
}

/** Arguments for one choice. H.264 and AAC first: they play on every phone. */
export function takeArgs(option: string): string[] {
  if (option === "mp3") return ["-f", "ba/b", "-x", "--audio-format", "mp3", "--audio-quality", "192K", "--embed-metadata"];
  if (option === "m4a") return ["-f", "ba[ext=m4a]/ba/b", "-x", "--audio-format", "m4a", "--embed-metadata"];
  const step = HEIGHTS.includes(Number(option)) ? Number(option) : 0;
  return ["-f", "bv*+ba/b", "-S", `${step ? `res:${step},` : ""}vcodec:h264,acodec:aac,ext:mp4:m4a`, "--merge-output-format", "mp4", "--remux-video", "webm>mp4/mkv>mp4/mov>mp4/flv>mp4/mp4"];
}

export const PROGRESS = "vv|%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress.speed)s|%(info.playlist_index)s|%(info.n_entries)s|%(info.format_id)s";
export function readProgress(line: string): { loaded: number; total: number; speed: number; index: number; count: number; part: string } | null {
  const parts = line.trim().split("|");
  if (parts[0] !== "vv" || parts.length < 8) return null;
  const number = (at: number) => { const value = Number(parts[at]); return Number.isFinite(value) && value > 0 ? Math.round(value) : 0; };
  return { loaded: number(1), total: number(2) || number(3), speed: number(4), index: number(5) || 1, count: number(6) || 1, part: parts[7]! };
}

/** The reason in plain words. Null: the downloader found no video here, photos are still possible. */
export function whyFailed(errors: string, siteName: string): string | null {
  const text = errors.toLowerCase();
  if (/drm/.test(text)) return "Эта запись защищена от скачивания";
  if (/private (?:video|account|post)|is private|protected tweet|only available for registered|only (?:be )?available to (?:members|friends)|join this channel/.test(text)) return "Запись закрытая: её видят только те, кому разрешил автор";
  if (/confirm your age|age.?restricted|inappropriate/.test(text)) return `${siteName} показывает эту запись только взрослым с аккаунтом`;
  if (/confirm you.?re not a bot|rate.?limit|too many requests|http error 429|ip address is blocked/.test(text)) return `${siteName} не отдаёт файлы нашему серверу без входа в аккаунт`;
  if (/login required|log ?in|sign in|cookies|authenticat|registered users|empty media response/.test(text)) return `${siteName} показывает эту запись только тем, кто вошёл в аккаунт`;
  if (/not available (?:in|from) your|geo.?restrict|blocked it in your country/.test(text)) return "Запись недоступна в стране, где стоит сервер";
  if (/not (?:currently )?live|live event will begin|premieres in|is offline/.test(text)) return "Эфир ещё не начался";
  if (/video unavailable|has been removed|no longer available|does not exist|not found|http error 404|deleted/.test(text)) return "Записи больше нет или ссылка неверная";
  if (/timed out|temporary failure|connection (?:reset|refused)|unable to download webpage/.test(text)) return `${siteName} не ответил. Попробуйте ещё раз`;
  return null;
}

export function safeName(title: string, ext: string): string {
  const clean = title.replace(/[^\p{L}\p{N}._ ()-]+/gu, " ").replace(/\s+/g, " ").replace(/^[. ]+/, "").trim().slice(0, 80).trim();
  return `${clean || "Файл"}.${ext}`;
}
const TYPES: Record<string, string> = { mp4: "video/mp4", m4v: "video/mp4", webm: "video/webm", mkv: "video/x-matroska", mov: "video/quicktime", mp3: "audio/mpeg", m4a: "audio/mp4", opus: "audio/ogg", ogg: "audio/ogg", aac: "audio/aac", wav: "audio/wav", flac: "audio/flac", jpg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif" };
export const typeOf = (ext: string): string | null => TYPES[ext.toLowerCase()] ?? null;
export const kindOf = (mime: string): GrabKind => mime.startsWith("audio/") ? "audio" : mime.startsWith("image/") ? "photo" : "video";
