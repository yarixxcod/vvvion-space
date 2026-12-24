export type ReplyTarget = { kind: "room" | "chat"; id: string };

/** The address a notification opens is also the address of the answer: /messages/<room> or /?chat=<chat>. */
export function replyTarget(value: unknown): ReplyTarget | null {
  if (typeof value !== "string" || value.length > 200) return null;
  const room = /^\/messages\/([A-Za-z0-9_-]{8,80})$/.exec(value);
  if (room) return { kind: "room", id: room[1]! };
  const chat = /^\/\?chat=([A-Za-z0-9-]{8,80})$/.exec(value);
  return chat ? { kind: "chat", id: chat[1]! } : null;
}
