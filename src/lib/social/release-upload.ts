import { RELEASE_UPLOAD_CHUNK } from "./release-rules.ts";

export class ReleaseRequestError extends Error {
  readonly status: number;

  constructor(message: string, status = 0) {
    super(message);
    this.status = status;
  }
}

function retryable(error: unknown) {
  if (!(error instanceof ReleaseRequestError)) return error instanceof TypeError || (error instanceof Error && error.name === "TimeoutError");
  return error.status === 0 || error.status === 408 || error.status === 425 || error.status === 429 || error.status >= 500;
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function retryReleaseRequest<T>(request: () => Promise<T>, attempts = 4): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await request();
    } catch (error) {
      if (attempt >= attempts || !retryable(error)) throw error;
      await wait(400 * 2 ** (attempt - 1));
    }
  }
}

type Progress = { received?: number; ready?: boolean };

function confirmedOffset(progress: Progress, size: number, step: number): number {
  const offset = progress.received;
  if (typeof offset !== "number" || !Number.isSafeInteger(offset) || offset < 0 || offset > size || (offset !== size && offset % step)) {
    throw new Error("Сервер вернул некорректный прогресс отправки");
  }
  return offset;
}

export async function sendReleaseParts(
  file: Blob,
  session: Progress & { chunkBytes?: number },
  send: (index: number, chunk: Blob, report: (bytes: number) => void) => Promise<Progress>,
  status: () => Promise<Progress>,
  report: (bytes: number) => void,
  pause: (ms: number) => Promise<void> = wait,
): Promise<void> {
  if (session.chunkBytes !== RELEASE_UPLOAD_CHUNK) throw new Error("Сервер ещё не поддерживает эту загрузку. Обновите страницу.");
  const step = session.chunkBytes;
  let offset = confirmedOffset(session, file.size, step);
  report(offset);
  while (offset < file.size) {
    const start = offset;
    const end = Math.min(start + step, file.size);
    const part = file.slice(start, end);
    for (let retry = 0; ; retry++) {
      try {
        const saved = await send(start / step, part, (loaded) => report(Math.min(end - 1, start + loaded)));
        offset = confirmedOffset(saved, file.size, step);
        if (offset < end) throw new Error("Сервер не подтвердил запись части установщика");
        break;
      } catch (error) {
        if (!retryable(error) && !(error instanceof ReleaseRequestError && error.status === 409)) throw error;
        let progress: Progress | undefined;
        try {
          progress = await status();
        } catch (statusError) {
          if (!retryable(statusError)) throw statusError;
        }
        if (progress) {
          const received = confirmedOffset(progress, file.size, step);
          if (received >= end) {
            offset = received;
            break;
          }
        }
        if (retry >= 3) throw error;
        report(start);
        await pause(500 * 2 ** retry);
      }
    }
    report(offset);
  }
}
