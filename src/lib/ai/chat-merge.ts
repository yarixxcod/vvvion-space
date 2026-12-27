import type { Chat, ChatMessage } from "./types.ts";

/** One conversation lives on several devices. Each of them may be behind, so copies are joined message by message and never replace each other. */
export const MAX_GONE = 400;
const FINAL_SYNC = 2_000_000_000;
const blank = (item: ChatMessage) => item.role === "assistant" && !item.content.trim() && !item.imageUrl && !item.error && !item.stopped && !item.live && !item.taskId;

/** Two copies of one message. An answer only grows: a device that left early must not shorten it. */
export function sameMessage(stored: ChatMessage, incoming: ChatMessage, stale: boolean): ChatMessage {
  if (stale) return stored;
  if (stored.role !== "assistant" || incoming.role !== "assistant") return incoming;
  const longer = stored.content.length > incoming.content.length;
  const finished = !stored.live && (stored.sync ?? 0) >= FINAL_SYNC && Boolean(incoming.live);
  if (!incoming.stopped && (longer || finished)) return incoming.live ? stored : { ...stored, ...(incoming.reactions ? { reactions: incoming.reactions } : {}) };
  // A tab that saved before the voice was ready must not take it away. A changed text loses it.
  if (!incoming.files?.length && !incoming.error && !incoming.stopped && !incoming.truncated && stored.content.trim() === incoming.content.trim()) {
    const voice = stored.files?.filter((file) => file.kind === "audio" && file.mime === "audio/ogg");
    if (voice?.length) return { ...incoming, files: voice };
  }
  return incoming;
}

/** [stale]: the incoming copy is older, so it only adds what is missing. `extra`: messages the incoming copy did not know of. */
export function mergeMessages(stored: readonly ChatMessage[], incoming: readonly ChatMessage[], gone: ReadonlySet<string>, stale = false): { messages: ChatMessage[]; extra: number; added: number; kept: boolean } {
  const mine = new Map(incoming.map((item) => [item.id, item])), theirs = new Map(stored.map((item) => [item.id, item]));
  const [first, second] = stale ? [stored, incoming] : [incoming, stored];
  const messages: ChatMessage[] = [];
  let kept = false;
  for (const item of first) {
    if (gone.has(item.id)) continue;
    const a = theirs.get(item.id), b = mine.get(item.id);
    const next = a && b ? sameMessage(a, b, stale) : item;
    if (a && b && next !== b) kept = true;
    messages.push(next);
  }
  const missing = second.filter((item) => !gone.has(item.id) && !(stale ? theirs : mine).has(item.id) && !blank(item));
  if (missing.length) {
    messages.push(...missing);
    messages.sort((a, b) => a.createdAt - b.createdAt);
  }
  return { messages, extra: stale ? 0 : missing.length, added: stale ? missing.length : 0, kept };
}

export const joinGone = (...lists: (readonly string[] | undefined)[]) => [...new Set(lists.flatMap((list) => list ?? []))].slice(-MAX_GONE);

/** The copy of this device and the one of the account. `unsent`: this device has messages the account does not know yet. */
export function joinRemote(local: Chat | undefined, remote: Chat): { chat: Chat; unsent: boolean } {
  if (!local) return { chat: { ...remote, rev: remote.updatedAt }, unsent: false };
  const gone = joinGone(remote.gone, local.gone);
  const joined = mergeMessages(local.messages, remote.messages, new Set(gone));
  return {
    chat: { ...remote, messages: joined.messages, rev: remote.updatedAt, ...(gone.length ? { gone } : {}) },
    unsent: joined.extra > 0 || (local.gone ?? []).some((id) => remote.messages.some((item) => item.id === id)),
  };
}

/** Before a changed copy is kept: which messages have left it since the last one. */
export function withGone(before: Chat | undefined, next: Chat): Chat {
  const here = new Set(next.messages.map((item) => item.id));
  const left = before?.messages.filter((item) => !here.has(item.id)).map((item) => item.id) ?? [];
  const gone = joinGone(before?.gone, next.gone, left).filter((id) => !here.has(id));
  return { ...next, ...(before?.rev && !next.rev ? { rev: before.rev } : {}), ...(gone.length ? { gone } : { gone: undefined }) };
}

/** A deleted message that comes back gets a new name: the old one is remembered as deleted everywhere. */
export function renewed(items: readonly ChatMessage[]): ChatMessage[] {
  const names = new Map(items.map((item) => [item.id, crypto.randomUUID() as string]));
  return items.map((item) => ({ ...item, id: names.get(item.id)!, ...(item.replyToUserId && names.has(item.replyToUserId) ? { replyToUserId: names.get(item.replyToUserId)! } : {}) }));
}
