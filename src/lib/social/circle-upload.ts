import { UPLOAD_MAX_BYTES } from "../files/upload-limit.ts";
import { getBearerToken } from "@/lib/auth/client";
import { rememberImageBlob } from "@/lib/image-download";

const CHUNK = 1_500_000;
const CHUNK_SMALL = 128_000;
/** The first piece is small; the next ones are as large as this connection carries in about five seconds. */
const CHUNK_FIRST = 256_000;
const PIECE_MS = 5_000;
/** Silence for this long means the connection is gone, however slow it was before. */
const STALL_MS = 45_000;
const PAUSES = [1_000, 2_000, 4_000, 8_000, 15_000, 30_000];
export const CIRCLE_MAX_BYTES = UPLOAD_MAX_BYTES;

async function pushBytes(
  id: string,
  file: File,
  onProgress?: (tick: UploadTick) => void,
  signal?: AbortSignal,
): Promise<void> {
  let offset = 0;
  let index = 0;
  let step = CHUNK_FIRST;
  onProgress?.(tick(0, file.size));
  while (offset < file.size) {
    if (signal?.aborted) throw uploadCanceled();
    const slice = file.slice(offset, offset + step);
    const raw = new Uint8Array(await slice.arrayBuffer());
    const from = offset;
    const body = { op: "chunk", id, index, data: bytesToBase64(raw) };
    const began = performance.now();
    await patiently(() => post(body, (loaded, total) => {
      const part = total ? loaded / total : 0;
      onProgress?.(tick(from + part * raw.length, file.size));
    }, signal), signal, () => onProgress?.({ ...tick(from, file.size), idle: true }));
    const speed = raw.length / Math.max(1, performance.now() - began);
    step = Math.round(Math.min(CHUNK, Math.max(CHUNK_SMALL, speed * PIECE_MS)));
    offset += raw.length;
    index += 1;
    onProgress?.(tick(offset, file.size));
  }
}

type UploadReply = { message?: string; id?: string; messageId?: string };

export class UploadTransportError extends Error {}

/** Waits for the network, and at least the given pause. */
function rest(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    let ready = false;
    const finish = () => { cleanup(); resolve(); };
    const stop = () => { cleanup(); reject(uploadCanceled()); };
    const online = () => { if (ready) finish(); };
    const timer = setTimeout(() => { ready = true; if (typeof navigator === "undefined" || navigator.onLine !== false) finish(); }, ms);
    const cleanup = () => { clearTimeout(timer); globalThis.removeEventListener?.("online", online); signal?.removeEventListener("abort", stop); };
    globalThis.addEventListener?.("online", online);
    signal?.addEventListener("abort", stop, { once: true });
    if (signal?.aborted) stop();
  });
}

/** Repeats a step the network interrupted. A refusal by the server is final and is not repeated. */
export async function patiently<T>(step: () => Promise<T>, signal?: AbortSignal, onWait?: () => void, pauses = PAUSES): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await step();
    } catch (error) {
      if (!(error instanceof UploadTransportError) || attempt >= pauses.length || signal?.aborted) throw error;
      onWait?.();
      await rest(pauses[attempt]!, signal);
    }
  }
}

const uploadCanceled = () => new DOMException("Upload canceled", "AbortError");
export function isCircleUploadCanceled(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}
type PendingFinish = { id: string; roomId: string; messageId: string; body: string; replyToId?: string };
const pendingFinish = new WeakMap<File, PendingFinish>();

async function post(body: unknown, onWire?: (loaded: number, total: number) => void, signal?: AbortSignal): Promise<UploadReply> {
  if (signal?.aborted) throw uploadCanceled();
  const payload = JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/circle-file");
    xhr.withCredentials = true;
    xhr.setRequestHeader("content-type", "application/json");
    const token = getBearerToken();
    if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    const stop = () => xhr.abort();
    signal?.addEventListener("abort", stop, { once: true });
    let stalled: ReturnType<typeof setTimeout>;
    const alive = () => { clearTimeout(stalled); stalled = setTimeout(() => { reject(new UploadTransportError("Не удалось подтвердить отправку файла")); xhr.abort(); }, STALL_MS); };
    alive();
    xhr.upload.onprogress = (event) => {
      alive();
      if (onWire && event.lengthComputable) onWire(event.loaded, event.total);
    };
    xhr.onerror = () => reject(new UploadTransportError("Не удалось подтвердить отправку файла"));
    xhr.onabort = () => reject(uploadCanceled());
    xhr.onloadend = () => { clearTimeout(stalled); signal?.removeEventListener("abort", stop); };
    xhr.onload = () => {
      let parsed: UploadReply | null = null;
      try {
        parsed = xhr.responseText ? (JSON.parse(xhr.responseText) as UploadReply) : null;
      } catch {
        parsed = null;
      }
      if (xhr.status < 200 || xhr.status >= 300) {
        const Err = xhr.status >= 500 ? UploadTransportError : Error;
        reject(new Err(parsed?.message || "Не удалось отправить файл"));
        return;
      }
      resolve(parsed ?? {});
    };
    xhr.send(payload);
  });
}

export type UploadTick = { ratio: number; loaded: number; total: number; idle?: boolean };

function tick(loaded: number, total: number): UploadTick {
  return { ratio: total ? loaded / total : 1, loaded, total };
}

function bytesToBase64(bytes: Uint8Array): string {
  let text = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    text += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(text);
}

export async function uploadCircleFile(options: {
  roomId: string;
  file: File;
  body?: string;
  messageId?: string;
  replyToId?: string;
  onProgress?: (tick: UploadTick) => void;
  /** The stored file keeps this id, so the sent message can be recognised even without an answer. */
  onStart?: (id: string) => void;
  signal?: AbortSignal;
}): Promise<{ messageId: string }> {
  if (options.file.size < 1) throw new Error("Файл пустой");
  if (options.file.size > CIRCLE_MAX_BYTES) throw new Error("Файл больше 200 МБ");
  const attachTo = options.messageId || "";
  let finish = pendingFinish.get(options.file);
  if (!finish || finish.roomId !== options.roomId || finish.messageId !== attachTo) {
    const started = await patiently(() => post({
      op: "start",
      roomId: options.roomId,
      name: options.file.name,
      mime: options.file.type || "application/octet-stream",
      size: options.file.size,
    }, undefined, options.signal), options.signal, () => options.onProgress?.({ ...tick(0, options.file.size), idle: true }));
    const id = typeof started.id === "string" ? started.id : "";
    if (!id) throw new Error("Не удалось начать загрузку");
    options.onStart?.(id);
    try {
      await pushBytes(id, options.file, options.onProgress, options.signal);
    } catch (error) {
      await post({ op: "cancel", id }).catch(() => undefined);
      throw error;
    }
    finish = { id, roomId: options.roomId, messageId: attachTo, body: attachTo ? "" : options.body || "", replyToId: options.replyToId };
    pendingFinish.set(options.file, finish);
  } else options.onStart?.(finish.id);
  const payload = { op: "finish", id: finish.id, body: finish.body, messageId: finish.messageId, replyToId: finish.replyToId };
  try {
    // The server may already have committed; the same upload ID is repeated, never a second message.
    const done = await patiently(() => post(payload, undefined, options.signal), options.signal,
      () => options.onProgress?.({ ...tick(options.file.size, options.file.size), idle: true }));
    const messageId = typeof done.messageId === "string" ? done.messageId : "";
    if (!messageId) throw new UploadTransportError("Не удалось подтвердить отправку файла");
    pendingFinish.delete(options.file);
    return { messageId };
  } catch (error) {
    // Only discard a staged upload on a definitive server rejection.
    // A retry after network failure must retain the same file and upload ID.
    if (!(error instanceof UploadTransportError) && !isCircleUploadCanceled(error) && !options.signal?.aborted) {
      pendingFinish.delete(options.file);
      await post({ op: "cancel", id: finish.id }).catch(() => undefined);
    }
    throw error;
  }
}

/** Puts a file on the server without a message: it waits there for its time. */
export async function uploadLaterFile(roomId: string, file: File, onProgress?: (tick: UploadTick) => void, signal?: AbortSignal): Promise<string> {
  if (file.size < 1) throw new Error("Файл пустой");
  if (file.size > CIRCLE_MAX_BYTES) throw new Error("Файл больше 200 МБ");
  const started = await patiently(() => post({ op: "start", roomId, name: file.name, mime: file.type || "application/octet-stream", size: file.size }, undefined, signal), signal);
  const id = typeof started.id === "string" ? started.id : "";
  if (!id) throw new Error("Не удалось начать загрузку");
  try { await pushBytes(id, file, onProgress, signal); return id; }
  catch (error) { await dropLaterFile(id); throw error; }
}
export const dropLaterFile = (id: string) => post({ op: "cancel", id }).catch(() => undefined);

export async function uploadChatFile(file: File, onProgress?: (tick: UploadTick) => void, signal?: AbortSignal): Promise<{ id: string }> {
  if (file.size < 1) throw new Error("Файл пустой");
  if (file.size > CIRCLE_MAX_BYTES) throw new Error("Файл больше 200 МБ");
  const started = await patiently(() => post({
    op: "start",
    scope: "chat",
    name: file.name,
    mime: file.type || "application/octet-stream",
    size: file.size,
  }, undefined, signal), signal);
  const id = typeof started.id === "string" ? started.id : "";
  if (!id) throw new Error("Не удалось начать загрузку");
  try {
    await pushBytes(id, file, onProgress, signal);
    await patiently(() => post({ op: "finish", id, scope: "chat" }, undefined, signal), signal);
    return { id };
  } catch (error) {
    await post({ op: "cancel", id }).catch(() => undefined);
    throw error;
  }
}

/** The same file as a picture of at most 640 pixels: for the chat, the shelf and the first moment of the viewer. */
export function circleSmallPath(id: string): string {
  return `${circleFilePath(id)}?small=1`;
}

export function circleFilePath(id: string): string {
  return `/api/circle-file/${encodeURIComponent(id)}`;
}

export async function fetchCircleBlob(id: string, signal?: AbortSignal): Promise<string> {
  const head = new Headers();
  const token = getBearerToken();
  if (token) head.set("Authorization", `Bearer ${token}`);
  const response = await fetch(circleFilePath(id), { headers: head, credentials: "same-origin", cache: "no-store", signal });
  if (!response.ok) throw new Error("Файл не открывается");
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  rememberImageBlob(url, blob);
  return url;
}
