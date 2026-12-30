type Budget = { limit: number | null; used: number };

/** How much of the nearer limit is spent, from 0 to 1 and above; null when there is no limit at all. */
export function spentShare(usage: { requests: Budget; tokens: Budget }): number | null {
  const shares = [usage.requests, usage.tokens].flatMap(({ limit, used }) => (limit === null ? [] : [limit > 0 ? used / limit : 1]));
  return shares.length ? Math.max(0, ...shares) : null;
}
