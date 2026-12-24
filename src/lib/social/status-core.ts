export type Health = "ok" | "slow" | "down" | "off";
export type AiHour = { at: number; requests: number; accepted: number };
export type StatusReport = {
  version: string;
  commit: string;
  checkedAt: string;
  /** Time this check spent on the server, so the page can tell the network apart. */
  tookMs: number;
  upSince: string;
  database: { state: Health; ms: number | null };
  ai: { state: Health; models: number; hours: AiHour[]; averageMs: number | null };
  disk: { state: Health; files: number; bytes: number };
  mega: { state: Health; ready: number; total: number; mine: "ready" | "waiting" | "none" };
  vpn: { state: Health; up: number; total: number };
  payments: { state: Health };
  push: { state: Health };
  jobs: { state: Health; at: string | null };
};

/** Fewer than this many requests say nothing about the service. */
const ENOUGH = 5;

/** Judged by the last hours with real traffic, not by a promise. */
export function aiHealth(hours: readonly AiHour[]): Health {
  let requests = 0;
  let accepted = 0;
  for (const hour of hours.slice(-3)) { requests += hour.requests; accepted += hour.accepted; }
  if (requests < ENOUGH) return "ok";
  return accepted === 0 ? "down" : accepted / requests < 0.6 ? "slow" : "ok";
}

export function fillHours(rows: readonly AiHour[], now: number, count = 24): AiHour[] {
  const known = new Map(rows.map((row) => [row.at, row]));
  const last = Math.floor(now / 3_600_000) * 3_600_000;
  return Array.from({ length: count }, (_, index) => {
    const at = last - (count - 1 - index) * 3_600_000;
    return known.get(at) ?? { at, requests: 0, accepted: 0 };
  });
}

export const nodesHealth = (up: number, total: number): Health => total === 0 ? "off" : up === 0 ? "down" : up < total ? "slow" : "ok";

export function overall(report: StatusReport): "ok" | "partial" | "down" {
  if (report.database.state === "down") return "down";
  const parts = [report.database, report.ai, report.disk, report.mega, report.vpn, report.payments, report.push, report.jobs];
  return parts.some((part) => part.state === "down" || part.state === "slow") ? "partial" : "ok";
}
