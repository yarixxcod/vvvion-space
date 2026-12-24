/** Pure Telegram protocol helpers; no credentials or database access. */
export function commandOf(text: string): { name: string; arg: string } | null {
  const match = /^\/([a-z0-9_]+)(?:@[A-Za-z0-9_]+)?(?:\s+([\s\S]*))?$/i.exec(text.trim());
  return match ? { name: match[1].toLowerCase(), arg: (match[2] || "").trim() } : null;
}
export function privateActor(
  chat: { id?: number | string; type?: string } | undefined,
  from?: { id?: number | string },
): boolean {
  return (
    chat?.type === "private" &&
    /^\d{1,20}$/.test(String(chat.id)) &&
    String(chat.id) === String(from?.id)
  );
}
export function safeBotError(value: unknown): string {
  const text = value instanceof Error ? value.message : "Сервис временно недоступен";
  return text
    .replace(
      /bot\d+:[A-Za-z0-9_-]+|\b\d{5,16}:[A-Za-z0-9_-]{20,90}|(?:sk-|Bearer\s+)[A-Za-z0-9_.-]+/gi,
      "[скрыто]",
    )
    .slice(0, 200);
}
