import { getSql } from "@/lib/db";
import { paymentAvailability } from "@/lib/pay/readiness.server";
import { jobsHealth, type JobRow } from "@/lib/jobs/schedule";
import { aiHealth, fillHours, nodesHealth, type StatusReport } from "./status-core";

const upSince = new Date(Date.now() - process.uptime() * 1000).toISOString();

export async function readStatus(userId: string): Promise<Omit<StatusReport, "version">> {
  const started = performance.now();
  const build = process.env.VVVION_BUILD_SHA || "";
  const payment = paymentAvailability().catch(() => "unavailable" as const);
  const result: Omit<StatusReport, "version"> = {
    commit: /^[a-f0-9]{40}$/i.test(build) ? build.slice(0, 7) : "",
    checkedAt: new Date().toISOString(), tookMs: 0, upSince,
    database: { state: "down", ms: null },
    ai: { state: "down", models: 0, hours: [], averageMs: null },
    disk: { state: "down", files: 0, bytes: 0 },
    mega: { state: "down", ready: 0, total: 0, mine: "none" },
    vpn: { state: "down", up: 0, total: 0 },
    payments: { state: "off" },
    push: { state: process.env.WEB_PUSH_PUBLIC_KEY && process.env.WEB_PUSH_PRIVATE_KEY ? "ok" : "off" },
    jobs: { state: "off", at: null },
  };
  try {
    const sql = await getSql();
    const asked = performance.now();
    await sql`select 1 as ok`;
    const ms = Math.max(1, Math.round(performance.now() - asked));
    result.database = { state: ms > 400 ? "slow" : "ok", ms };
    const [models, hours, disk, nodes, grant, vpn, jobs] = await Promise.allSettled([
      sql<{ n: number }>`select count(*)::int as n from catalog_models where lower(name) not like 'service:%'`,
      sql<{ at: number | string; requests: number | string; accepted: number | string; elapsed: number | string }>`
        select (extract(epoch from bucket) * 1000)::bigint as at, sum(requests)::bigint as requests, sum(accepted)::bigint as accepted, sum(elapsed_ms)::bigint as elapsed
        from provider_usage_hourly where bucket > now() - interval '24 hours' group by bucket`,
      sql<{ n: number; bytes: number | string }>`select ((select count(*) from disk_files where user_id = ${userId}) + (select count(*) from file_uploads where user_id = ${userId} and room_id = 'chat' and received = size))::int as n, disk_used(${userId}) as bytes`,
      sql<{ ready: number; total: number }>`select count(*) filter (where status = 'ready')::int as ready, count(*)::int as total from mega_nodes`,
      sql<{ status: string | null }>`select n.status from mega_grants g left join mega_nodes n on n.id = g.node_id where g.user_id = ${userId} and g.until_at > now()`,
      sql<{ up: number; total: number }>`select count(*) filter (where reach = 'up')::int as up, count(*) filter (where reach <> 'unknown')::int as total from vpn_nodes where enabled and not maintenance`,
      sql<JobRow>`select name, finished_at, failed from scheduled_jobs`,
    ]);
    if (hours.status === "fulfilled" && models.status === "fulfilled") {
      const rows = hours.value.map((row) => ({ at: Number(row.at), requests: Number(row.requests), accepted: Number(row.accepted), elapsed: Number(row.elapsed) }));
      const filled = fillHours(rows.map(({ at, requests, accepted }) => ({ at, requests, accepted })), Date.now());
      const total = rows.reduce((sum, row) => sum + row.requests, 0);
      const count = Number(models.value[0]?.n ?? 0);
      result.ai = { state: count ? aiHealth(filled) : "off", models: count, hours: filled, averageMs: total ? Math.round(rows.reduce((sum, row) => sum + row.elapsed, 0) / total) : null };
    }
    if (disk.status === "fulfilled") result.disk = { state: "ok", files: Number(disk.value[0]?.n ?? 0), bytes: Number(disk.value[0]?.bytes ?? 0) };
    if (nodes.status === "fulfilled") {
      const { ready = 0, total = 0 } = nodes.value[0] ?? {};
      const mine = grant.status === "fulfilled" ? grant.value[0] : undefined;
      result.mega = { state: nodesHealth(Number(ready), Number(total)), ready: Number(ready), total: Number(total), mine: mine ? mine.status === "ready" ? "ready" : "waiting" : "none" };
    }
    if (vpn.status === "fulfilled") {
      const { up = 0, total = 0 } = vpn.value[0] ?? {};
      result.vpn = { state: nodesHealth(Number(up), Number(total)), up: Number(up), total: Number(total) };
    }
    if (jobs.status === "fulfilled") result.jobs = jobsHealth(jobs.value, process.env.VVVION_SCHEDULER === "1", Date.now());
  } catch { /* the report already says that the database is down */ }
  const pay = await payment;
  result.payments = { state: pay === "ready" ? "ok" : pay === "disabled" ? "off" : "down" };
  result.tookMs = Math.round(performance.now() - started);
  return result;
}
