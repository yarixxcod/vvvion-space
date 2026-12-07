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

/** Responses without an explicit finish reason may be legacy JSON or a
 * stream ending in [DONE]. Explicit cancellations/filters never react. */
export function acceptedReplyFinish(reason: unknown): boolean {
  return reason == null || reason === "" ||
    (typeof reason === "string" && ["stop", "end_turn", "complete", "completed", "stop_sequence"].includes(reason.toLowerCase()));
}

export function replyPermitsReaction(payload: Record<string, unknown>): boolean {
  const choice: unknown = Array.isArray(payload.choices) ? payload.choices[0] : null;
  return acceptedReplyFinish(choice && typeof choice === "object" ? (choice as { finish_reason?: unknown }).finish_reason : undefined);
}
