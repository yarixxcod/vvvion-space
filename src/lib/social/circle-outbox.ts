export type CircleUploadBatch<T> = {
  body: string;
  files: T[];
  index: number;
  messageId?: string;
  replyToId?: string;
};

/**
 * Each successful file upload returns the destination message. On failure resume
 * from the first unacknowledged file rather than retrying the sent prefix.
 */
export async function sendCircleBatch<T>(
  batch: CircleUploadBatch<T>,
  send: (file: T, checkpoint: CircleUploadBatch<T>) => Promise<{ messageId: string }>,
): Promise<{ ok: true; messageId: string } | { ok: false; error: unknown; retry: CircleUploadBatch<T> }> {
  let checkpoint = batch;
  try {
    for (; checkpoint.index < checkpoint.files.length;) {
      const message = await send(checkpoint.files[checkpoint.index], checkpoint);
      if (!message.messageId || (checkpoint.messageId && message.messageId !== checkpoint.messageId)) throw new Error("Не удалось подтвердить вложение");
      checkpoint = { ...checkpoint, messageId: message.messageId, index: checkpoint.index + 1 };
    }
    if (!checkpoint.messageId) throw new Error("Не удалось подтвердить сообщение");
    return { ok: true, messageId: checkpoint.messageId };
  } catch (error) {
    return { ok: false, error, retry: checkpoint };
  }
}

/** Fresh server rows take precedence over overlapping historical rows. */
export function mergeCircleRows<T extends { id: string }>(older: T[], current: T[]): T[] {
  const ids = new Set(current.map(message => message.id));
  return [...older.filter(message => !ids.has(message.id)), ...current];
}

/** Preserve the contiguous seam between loaded older pages and a sliding newest page. */
export function shiftedCircleRows<T extends { id: string; createdAt: string }>(previous: T[], newest: T[]): T[] {
  const first = newest[0];
  if (!first) return [];
  const inside = previous.findIndex(row => row.id === first.id);
  if (inside >= 0) return previous.slice(0, inside);
  const floor = Date.parse(first.createdAt);
  return previous.filter(row => {
    const at = Date.parse(row.createdAt);
    return at < floor || (at === floor && row.createdAt === first.createdAt && row.id < first.id);
  });
}

export function threadedDraftKey(owner: string, room: string): string {
  return `vv.circle.draft.${owner}:${room}`;
}
