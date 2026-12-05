// Stored history is limited by the bytes it occupies, not by the number of turns.
export const MAX_CLOUD_CHAT_BYTES = 3_800_000;
export const MAX_CLOUD_MESSAGE_CONTENT = 1_000_000;

export function fitsCloudChat(messages: readonly { content: string }[], serialized: string): boolean {
  return messages.every((item) => item.content.length <= MAX_CLOUD_MESSAGE_CONTENT) &&
    new TextEncoder().encode(serialized).length <= MAX_CLOUD_CHAT_BYTES;
}
