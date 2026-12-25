/** Live memory of how each provider behaves, kept by this process only.
 * It changes the order of attempts and their waits; it never hides a provider,
 * so when everything is failing every slot is still tried. */
type Health = { faults: number; openUntil: number; ms?: number; samples: number; seenAt: number };

const state = new Map<string, Health>();
const MAX_TRACKED = 500;
const FRESH_MS = 10 * 60_000;
const MIN_SAMPLES = 3;

function row(id: string): Health {
  let found = state.get(id);
  if (!found) {
    if (state.size >= MAX_TRACKED) state.delete(state.keys().next().value!);
    found = { faults: 0, openUntil: 0, samples: 0, seenAt: 0 };
    state.set(id, found);
  }
  return found;
}

export function noteProviderReply(id: string | undefined, ms: number, now = Date.now()) {
  if (!id) return;
  const health = row(id);
  const stale = now - health.seenAt > FRESH_MS;
  health.ms = stale || health.ms === undefined ? ms : health.ms * 0.7 + ms * 0.3;
  health.samples = stale ? 1 : health.samples + 1;
  health.seenAt = now;
  health.faults = 0;
  health.openUntil = 0;
}

/** Wrong parameters (400/422) say nothing about the provider itself. */
export function noteProviderFault(id: string | undefined, status: number, retryAfterMs = 0, now = Date.now()) {
  if (!id || status === 400 || status === 413 || status === 422) return;
  const health = row(id);
  health.faults += 1;
  const rest = [401, 402, 403, 404].includes(status) ? 10 * 60_000
    : status === 429 ? Math.max(20_000, retryAfterMs)
    : health.faults < 2 ? 0 : 15_000 * 2 ** Math.min(5, health.faults - 2);
  health.openUntil = Math.max(health.openUntil, now + Math.min(rest, 10 * 60_000));
}

export function providerResting(id: string | undefined, now = Date.now()) {
  return Boolean(id && (state.get(id)?.openUntil ?? 0) > now);
}

/** How long until the first of these providers may be asked again. */
export function soonestReturn(targets: readonly { id?: string }[], now = Date.now()): number {
  const waits = targets.map((target) => Math.max(0, (target.id ? state.get(target.id)?.openUntil ?? 0 : 0) - now));
  return waits.length ? Math.min(...waits) : 0;
}

function freshSpeed(id: string | undefined, now: number) {
  const health = id ? state.get(id) : undefined;
  return health?.ms !== undefined && health.samples >= MIN_SAMPLES && now - health.seenAt <= FRESH_MS ? health.ms : undefined;
}

/** Healthy first in the order given, clearly slower ones next, resting ones last. */
export function orderByHealth<T extends { id?: string; paused?: boolean }>(targets: T[], now = Date.now()): T[] {
  if (targets.length < 2) return targets;
  const speeds = targets.map((target) => freshSpeed(target.id, now)).filter((ms) => ms !== undefined);
  const best = speeds.length ? Math.min(...speeds) : 0;
  const rank = (target: T) => {
    if (target.paused) return 3;
    if (providerResting(target.id, now)) return 2;
    const ms = freshSpeed(target.id, now);
    return ms !== undefined && ms > best * 3 && ms > best + 2_500 ? 1 : 0;
  };
  return targets.map((target, index) => ({ target, index, rank: rank(target) }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map((item) => item.target);
}

/** With a backup available, do not wait the full limit for a provider that is
 * recovering or has gone silent far beyond its own usual pace. */
export function healthyWait(id: string | undefined, limitMs: number, hasBackup: boolean, now = Date.now()) {
  if (!hasBackup || !id) return limitMs;
  if ((state.get(id)?.faults ?? 0) >= 2) return Math.min(limitMs, 10_000);
  const ms = freshSpeed(id, now);
  return ms === undefined ? limitMs : Math.min(limitMs, Math.max(12_000, ms * 5));
}

export function resetProviderHealth() { state.clear(); }

/** One conversation stays with one provider, so its prompt cache keeps working;
 * different conversations still spread evenly. */
export function stickySlot(key: string, count: number) {
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 16777619);
  return (hash >>> 0) % count;
}
