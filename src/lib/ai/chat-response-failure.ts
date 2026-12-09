export type RetryableChatFailure = "empty" | "timeout" | "unavailable";

export function readRetryableChatFailure(value: unknown): RetryableChatFailure | undefined {
  return value === "empty" || value === "timeout" || value === "unavailable" ? value : undefined;
}

export function providerUnavailable(status: number): RetryableChatFailure | undefined {
  return status === 408 || status === 504 ? "timeout"
    : [500, 502, 503, 520, 521, 522, 523, 524, 529].includes(status) ? "unavailable" : undefined;
}

const blockedCode = /^[a-z0-9_ -]*(?:content[_ -]?(?:filter|policy)|safety|moderat|guardrail|blocked_prompt|responsibleai|policy_violation|prohibited_content)[a-z0-9_ -]*$/i;

/** Explicit provider safety/refusal signals are terminal, not a reason to switch. */
export function providerBlocked(payload: unknown): boolean {
  if (!payload || typeof payload !== "object") return false;
  const row = payload as Record<string, unknown>;
  const first = Array.isArray(row.choices) ? row.choices[0] : null;
  const choice = first && typeof first === "object" ? first as Record<string, unknown> : {};
  const raw = choice.message ?? choice.delta;
  const message = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  const error = row.error && typeof row.error === "object" ? row.error as Record<string, unknown> : {};
  return (typeof message.refusal === "string" && Boolean(message.refusal.trim()))
    || typeof row.type === "string" && /^response\.refusal(?:\.delta|\.done)?$/i.test(row.type)
    || [choice.finish_reason, error.code, error.type, row.code, row.type]
      .some((code) => typeof code === "string" && blockedCode.test(code))
    || [row.error, error.message, row.message].some((message) =>
      typeof message === "string" && /^\s*(?:content (?:filter(?:ed)?|policy)|safety(?: policy| filter)?|moderation(?: check)?|request (?:rejected|blocked) (?:by|for)|policy violation)/i.test(message));
}

export class ProviderReplyDenied extends Error {
  constructor() {
    super("Provider denied this reply");
    this.name = "ProviderReplyDenied";
  }
}
