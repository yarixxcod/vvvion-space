import { sniffMime } from "./file-accept";

import { STORY_MAX_BYTES, STORY_VIDEO_SECONDS } from "./circle-story-limits";

const VIDEO_DURATION_TOLERANCE = 0.1;
export const STORY_LIMITS: Readonly<Record<string, number>> = Object.freeze({
  "image/jpeg": STORY_MAX_BYTES,
  "image/png": STORY_MAX_BYTES,
  "image/webp": STORY_MAX_BYTES,
  "video/mp4": STORY_MAX_BYTES,
  "video/webm": STORY_MAX_BYTES,
});
const TOO_LARGE = 16_000_000;
const MAX_SIDE = 6000;

function goodSize(w: number, h: number): boolean {
  return w > 0 && h > 0 && w <= MAX_SIDE && h <= MAX_SIDE && w * h <= TOO_LARGE;
}

function jpeg(b: Buffer): boolean {
  if (b.length < 17 || b.readUInt16BE(b.length - 2) !== 0xffd9) return false;
  let i = 2;
  while (i + 4 <= b.length && b[i++] === 0xff) {
    while (i < b.length && b[i] === 0xff) i++;
    const type = b[i++];
    if (type === 0xda || type === 0xd9 || i + 2 > b.length) return false;
    const n = b.readUInt16BE(i);
    if (n < 2 || n > b.length - i) return false;
    if (type >= 0xc0 && type <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(type)) {
      return n >= 8 && goodSize(b.readUInt16BE(i + 5), b.readUInt16BE(i + 3));
    }
    i += n;
  }
  return false;
}

function webp(b: Buffer): boolean {
  if (b.length < 30 || b.readUInt32LE(4) !== b.length - 8) return false;
  switch (b.toString("ascii", 12, 16)) {
    case "VP8X":
      return (
        b.readUInt32LE(16) === 10 &&
        !(b[20] & 2) &&
        goodSize(b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1)
      );
    case "VP8L":
      return (
        b[20] === 0x2f &&
        goodSize((b.readUInt32LE(21) & 0x3fff) + 1, ((b.readUInt32LE(21) >>> 14) & 0x3fff) + 1)
      );
    case "VP8 ":
      return (
        b.readUIntBE(23, 3) === 0x9d012a &&
        goodSize(b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff)
      );
    default:
      return false;
  }
}

type Box = { tag: string; data: number; end: number };
function* boxes(b: Buffer, start: number, end: number): Generator<Box> {
  for (let count = 0; start + 8 <= end && count < 2048; count++) {
    const tag = b.toString("ascii", start + 4, start + 8);
    let size = b.readUInt32BE(start);
    let header = 8;
    if (size === 1) {
      if (start + 16 > end || b.readUInt32BE(start + 8) !== 0) return;
      size = b.readUInt32BE(start + 12);
      header = 16;
    }
    if (size === 0) size = end - start;
    if (size < header || size > end - start) return;
    yield { tag, data: start + header, end: start + size };
    start += size;
  }
}

function mp4Duration(b: Buffer): number | null {
  const top = [...boxes(b, 0, b.length)];
  if (
    top[0]?.tag !== "ftyp" ||
    top[0].end - top[0].data < 8 ||
    !top.some((m) => m.tag === "mdat" && m.end > m.data) ||
    top.some((m) => m.tag === "moof")
  )
    return null;
  const moov = top.find((m) => m.tag === "moov");
  if (!moov) return null;
  const movie = [...boxes(b, moov.data, moov.end)];
  if (movie.some((x) => x.tag === "mvex")) return null;
  const info = movie.find((m) => m.tag === "mvhd");
  if (!info) return null;
  const version = b[info.data];
  const v1 = version === 1;
  if ((!v1 && version !== 0) || info.end - info.data < (v1 ? 32 : 20)) return null;
  const timescale = b.readUInt32BE(info.data + (v1 ? 20 : 12));
  const duration = v1 ? Number(b.readBigUInt64BE(info.data + 24)) : b.readUInt32BE(info.data + 16);
  const video = movie
    .filter((m) => m.tag === "trak")
    .some((track) => {
      for (const mdia of boxes(b, track.data, track.end)) {
        if (mdia.tag !== "mdia") continue;
        for (const h of boxes(b, mdia.data, mdia.end)) {
          if (
            h.tag === "hdlr" &&
            h.end - h.data >= 12 &&
            b.toString("ascii", h.data + 8, h.data + 12) === "vide"
          )
            return true;
        }
      }
      return false;
    });
  return video && timescale > 0 ? duration / timescale : null;
}

function vint(b: Buffer, at: number, end: number, max: number, withMarker: boolean) {
  if (at >= end) return null;
  const first = b[at];
  let mark = 0x80;
  let n = 1;
  while (mark && !(first & mark)) {
    mark >>= 1;
    n++;
  }
  if (!mark || n > max || at + n > end) return null;
  let value = withMarker ? first : first & (mark - 1);
  let unknown = !withMarker && value === mark - 1;
  for (let k = 1; k < n; k++) {
    value = value * 256 + b[at + k];
    unknown = unknown && b[at + k] === 255;
  }
  if (!unknown && !Number.isSafeInteger(value)) return null;
  return { n, value, unknown };
}

function* ebml(
  b: Buffer,
  start: number,
  end: number,
): Generator<{ id: number; data: number; end: number }> {
  for (let count = 0; start < end && count < 2048; count++) {
    const id = vint(b, start, end, 4, true);
    if (!id) return;
    const size = vint(b, start + id.n, end, 8, false);
    if (!size) return;
    const data = start + id.n + size.n;
    if (size.unknown && id.value !== 0x18538067) return;
    const next = size.unknown ? end : data + size.value;
    if (next > end) return;
    yield { id: id.value, data, end: next };
    start = next;
  }
}

function webmDuration(b: Buffer): number | null {
  const top = [...ebml(b, 0, b.length)];
  const header = top[0];
  if (
    header?.id !== 0x1a45dfa3 ||
    ![...ebml(b, header.data, header.end)].some(
      (x) =>
        x.id === 0x4282 && x.end - x.data === 4 && b.toString("ascii", x.data, x.end) === "webm",
    )
  )
    return null;
  const segment = top.find((x) => x.id === 0x18538067);
  if (!segment) return null;
  const children = [...ebml(b, segment.data, segment.end)];
  const info = children.find((x) => x.id === 0x1549a966);
  const tracks = children.find((x) => x.id === 0x1654ae6b);
  if (!info || !tracks) return null;
  const video = [...ebml(b, tracks.data, tracks.end)].some(
    (x) =>
      x.id === 0xae &&
      [...ebml(b, x.data, x.end)].some(
        (t) => t.id === 0x83 && t.end - t.data === 1 && b[t.data] === 1,
      ),
  );
  if (!video) return null;
  let scale = 1_000_000;
  let duration: number | null = null;
  for (const { id, data, end } of ebml(b, info.data, info.end)) {
    if (id === 0x2ad7b1 && end - data >= 1 && end - data <= 6)
      scale = b.readUIntBE(data, end - data);
    if (id === 0x4489) {
      if (end - data === 4) duration = b.readFloatBE(data);
      if (end - data === 8) duration = b.readDoubleBE(data);
    }
  }
  return duration === null ? null : (duration * scale) / 1_000_000_000;
}

/** Bounded metadata validation, not a full media decoder. Only inert MIME types are served. */
export function validStoryMedia(mime: string, bytes: Buffer): boolean {
  const cap = Object.hasOwn(STORY_LIMITS, mime) ? STORY_LIMITS[mime] : 0;
  if (!cap || bytes.length > cap || sniffMime(bytes) !== mime) return false;
  if (mime === "image/jpeg") return jpeg(bytes);
  if (mime === "image/png") {
    return (
      bytes.length >= 57 &&
      bytes.readBigUInt64BE(0) === 0x89504e470d0a1a0an &&
      bytes.readUInt32BE(8) === 13 &&
      bytes.toString("ascii", 12, 16) === "IHDR" &&
      bytes.toString("ascii", bytes.length - 8, bytes.length - 4) === "IEND" &&
      goodSize(bytes.readUInt32BE(16), bytes.readUInt32BE(20))
    );
  }
  if (mime === "image/webp") return webp(bytes);
  const duration = mime === "video/mp4" ? mp4Duration(bytes) : webmDuration(bytes);
  return (
    duration !== null &&
    Number.isFinite(duration) &&
    duration > 0 &&
    duration <= STORY_VIDEO_SECONDS + VIDEO_DURATION_TOLERANCE
  );
}
