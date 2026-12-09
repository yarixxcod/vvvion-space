import type { Chat } from "./types.ts";

type OpenState = {
  linkedId?: string;
  userChose: boolean;
  active: boolean;
};

/**
 * Reopening or marking an old chat read changes its storage updatedAt. Prefer
 * actual conversation activity, and use storage times only to break ties (or
 * as a fallback for old records whose messages lack timestamps).
 */
function activity(chat: Chat): number {
  let last = 0;
  for (const message of chat.messages) {
    if (Number.isFinite(message.createdAt)) last = Math.max(last, message.createdAt);
  }
  if (last > 0) return last;
  if (Number.isFinite(chat.createdAt) && chat.createdAt > 0) return chat.createdAt;
  return Number.isFinite(chat.updatedAt) ? chat.updatedAt : 0;
}

export function initialChat(chats: readonly Chat[], state: OpenState): Chat | undefined {
  if (state.userChose || state.active) return undefined;
  const linked = state.linkedId && chats.find((chat) => chat.id === state.linkedId);
  if (linked) return linked;
  let latest: Chat | undefined;
  let mostRecent = -Infinity;
  for (const chat of chats) {
    if (!chat.messages.length) continue; // Never reopen an empty saved shell.
    const at = activity(chat);
    if (!latest || at > mostRecent || (at === mostRecent && chat.updatedAt > latest.updatedAt)) {
      latest = chat;
      mostRecent = at;
    }
  }
  return latest;
}
