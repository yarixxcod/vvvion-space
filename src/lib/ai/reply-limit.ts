/** The first choice is the only choice rendered by the chat transport. */
export function replyHitLimit(payload: unknown): boolean {
  if (!payload || typeof payload !== "object") return false;
  const data = payload as { choices?: unknown };
  if (!Array.isArray(data.choices)) return false;
  const choice: unknown = data.choices[0];
  if (!choice || typeof choice !== "object") return false;
  const finish = (choice as { finish_reason?: unknown }).finish_reason;
  return typeof finish === "string" && ["length", "max_tokens", "max_output_tokens"].includes(finish.toLowerCase());
}
