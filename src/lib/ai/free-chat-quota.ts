export type FreeChatQuota = { resetAt: number | null; plan?: "free" | "premium" };

export function readFreeChatQuota(value: unknown): FreeChatQuota | undefined {
  if (!value || typeof value !== "object") return undefined;
  const { resetAt, plan } = value as { resetAt?: unknown; plan?: unknown };
  const details = plan === "premium" || plan === "free" ? { plan } as const : {};
  if (resetAt === null) return { resetAt, ...details };
  if (
    typeof resetAt === "number" &&
    Number.isSafeInteger(resetAt) &&
    resetAt > 0 &&
    resetAt < 4_102_444_800_000
  ) {
    return { resetAt, ...details };
  }
  return undefined;
}

export function freeQuotaTime(resetAt: number | null, now: number) {
  if (resetAt === null) return { kind: "unknown" as const };
  if (resetAt <= now) return { kind: "elapsed" as const };
  const minutes = Math.ceil((resetAt - now) / 60_000);
  return { kind: "waiting" as const, hours: Math.floor(minutes / 60), minutes: minutes % 60 };
}
