import { UPLOAD_MAX_BYTES } from "../files/upload-limit.ts";
import { getBearerToken } from "@/lib/auth/client";
import { rememberImageBlob } from "@/lib/image-download";

const CHUNK = 1_500_000;
export const CIRCLE_MAX_BYTES = UPLOAD_MAX_BYTES;

async function pushBytes(
  id: string,
  file: File,
  onProgress?: (tick: UploadTick) => void,
  signal?: AbortSignal,
): Promise<void> {
  const startedAt = performance.now();
  let offset = 0;
  let index = 0;
  onProgress?.(tick(0, file.size, startedAt));
  while (offset < file.size) {
    if (signal?.aborted) throw uploadCanceled();
    const slice = file.slice(offset, offset + CHUNK);
    const raw = new Uint8Array(await slice.arrayBuffer());
    const from = offset;
    await post({ op: "chunk", id, index, data: bytesToBase64(raw) }, (loaded, total) => {
      const part = total ? loaded / total : 0;
      onProgress?.(tick(from + part * raw.length, file.size, startedAt));
    }, signal);
    offset += raw.length;
    index += 1;
    onProgress?.(tick(offset, file.size, startedAt));
  }
}

type UploadReply = { message?: string; id?: string; messageId?: string };

class UploadTransportError extends Error {}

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
    xhr.timeout = 60_000;
    xhr.setRequestHeader("content-type", "application/json");
    const token = getBearerToken();
    if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    const stop = () => xhr.abort();
    signal?.addEventListener("abort", stop, { once: true });
    xhr.upload.onprogress = (event) => {
      if (onWire && event.lengthComputable) onWire(event.loaded, event.total);
    };
    xhr.onerror = () => reject(new UploadTransportError("Не удалось подтвердить отправку файла"));
    xhr.ontimeout = () => reject(new UploadTransportError("Не удалось подтвердить отправку файла"));
    xhr.onabort = () => reject(uploadCanceled());
    xhr.onloadend = () => signal?.removeEventListener("abort", stop);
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

export type UploadTick = { ratio: number; loaded: number; total: number; speed: number };

function tick(loaded: number, total: number, started: number): UploadTick {
  const seconds = Math.max(0.25, (performance.now() - started) / 1000);
  return { ratio: total ? loaded / total : 1, loaded, total, speed: loaded / seconds };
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
  signal?: AbortSignal;
}): Promise<{ messageId: string }> {
  if (options.file.size < 1) throw new Error("Файл пустой");
  if (options.file.size > CIRCLE_MAX_BYTES) throw new Error("Файл больше 200 МБ");
  const attachTo = options.messageId || "";
  let finish = pendingFinish.get(options.file);
  if (!finish || finish.roomId !== options.roomId || finish.messageId !== attachTo) {
    const started = await post({
      op: "start",
      roomId: options.roomId,
      name: options.file.name,
      mime: options.file.type || "application/octet-stream",
      size: options.file.size,
    }, undefined, options.signal);
    const id = typeof started.id === "string" ? started.id : "";
    if (!id) throw new Error("Не удалось начать загрузку");
    try {
      await pushBytes(id, options.file, options.onProgress, options.signal);
    } catch (error) {
      await post({ op: "cancel", id }).catch(() => undefined);
      throw error;
    }
    finish = { id, roomId: options.roomId, messageId: attachTo, body: attachTo ? "" : options.body || "", replyToId: options.replyToId };
    pendingFinish.set(options.file, finish);
  }
  const payload = { op: "finish", id: finish.id, body: finish.body, messageId: finish.messageId, replyToId: finish.replyToId };
  try {
    let done: UploadReply;
    try {
      done = await post(payload, undefined, options.signal);
    } catch (error) {
      if (!(error instanceof UploadTransportError) || options.signal?.aborted) throw error;
      // The server may already have committed; repeat the same upload ID.
      done = await post(payload, undefined, options.signal);
    }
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

export async function uploadChatFile(file: File, onProgress?: (tick: UploadTick) => void, signal?: AbortSignal): Promise<{ id: string }> {
  if (file.size < 1) throw new Error("Файл пустой");
  if (file.size > CIRCLE_MAX_BYTES) throw new Error("Файл больше 200 МБ");
  const started = await post({
    op: "start",
    scope: "chat",
    name: file.name,
    mime: file.type || "application/octet-stream",
    size: file.size,
  }, undefined, signal);
  const id = typeof started.id === "string" ? started.id : "";
  if (!id) throw new Error("Не удалось начать загрузку");
  try {
    await pushBytes(id, file, onProgress, signal);
    await post({ op: "finish", id, scope: "chat" }, undefined, signal);
    return { id };
  } catch (error) {
    await post({ op: "cancel", id }).catch(() => undefined);
    throw error;
  }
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
