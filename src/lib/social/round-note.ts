/** A round video message, as in Telegram: a short square clip that the file name marks, "circle-23.webm" being 23 seconds long. */
const ROUND = /^circle(?:-(\d{1,2}))?\.(?:webm|mp4)$/i;
export const ROUND_LIMIT = 60;

export const isRoundNote = (name: string, mime: string) => ROUND.test(name) && /^video\//i.test(mime);
/** The browser writes WebM without a length, so the name carries it. */
export const roundSeconds = (name: string) => Number(ROUND.exec(name)?.[1] ?? 0);
export const roundName = (seconds: number, mime: string) => `circle-${Math.min(ROUND_LIMIT, Math.max(1, Math.round(seconds)))}.${/mp4/i.test(mime) ? "mp4" : "webm"}`;
