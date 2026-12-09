export type FreeChatQuota = { resetAt: number | null };

export function readFreeChatQuota(value: unknown): FreeChatQuota | undefined {
  if (!value || typeof value !== "object") return undefined;
  const { resetAt } = value as { resetAt?: unknown };
  if (resetAt === null) return { resetAt };
  if (
    typeof resetAt === "number" &&
    Number.isSafeInteger(resetAt) &&
    resetAt > 0 &&
    resetAt < 4_102_444_800_000
  ) {
    return { resetAt };
  }
  return undefined;
}

export function freeQuotaTime(resetAt: number | null, now: number) {
  if (resetAt === null) return { kind: "unknown" as const };
  if (resetAt <= now) return { kind: "elapsed" as const };
  const minutes = Math.ceil((resetAt - now) / 60_000);
  return { kind: "waiting" as const, hours: Math.floor(minutes / 60), minutes: minutes % 60 };
}
