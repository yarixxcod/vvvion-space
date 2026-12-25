import { cpus, freemem, loadavg, totalmem } from "node:os";
import { readFile, statfs } from "node:fs/promises";
import { getSql } from "@/lib/db";
import type { AdminOverview } from "./admin-overview";

const percent = (part: number, whole: number) => (whole > 0 ? Math.max(0, Math.min(100, Math.round((part / whole) * 100))) : null);

async function memory() {
  // "Free" memory ignores the cache that Linux gives back at once.
  const info = await readFile("/proc/meminfo", "utf8").catch(() => "");
  const total = Number(/^MemTotal:\s+(\d+)/m.exec(info)?.[1]), ready = Number(/^MemAvailable:\s+(\d+)/m.exec(info)?.[1]);
  return total && ready ? percent(total - ready, total) : percent(totalmem() - freemem(), totalmem());
}

export async function readOverview(): Promise<AdminOverview> {
  const sql = await getSql();
  const [[people], [work], days, [made], [backup], ram, disk] = await Promise.all([
    sql<{ members: number; week: number; online: number; tickets: number }>`
      select (select count(*)::int from "user") as members,
        (select count(*)::int from "user" where "createdAt" > now() - interval '7 days') as week,
        (select count(*)::int from user_presence where last_seen_at > now() - interval '5 minutes') as online,
        (select count(*)::int from support_tickets where status in ('new', 'open')) as tickets
    `,
    sql<{ asked: number; before: number; failed: number }>`
      select count(*) filter (where created_at > now() - interval '24 hours')::int as asked,
        count(*) filter (where created_at <= now() - interval '24 hours')::int as before,
        count(*) filter (where created_at > now() - interval '24 hours' and not ok)::int as failed
      from chat_attempts where created_at > now() - interval '48 hours'
    `,
    sql<{ day: string; requests: number }>`
      select to_char(d.day, 'YYYY-MM-DD') as day, count(a.id)::int as requests
      from generate_series((now() at time zone 'UTC')::date - 6, (now() at time zone 'UTC')::date, interval '1 day') as d(day)
      left join chat_attempts a on a.created_at >= d.day at time zone 'UTC' and a.created_at < (d.day + interval '1 day') at time zone 'UTC'
      group by d.day order by d.day
    `,
    sql<{ n: number }>`select count(*)::int as n from saved_artifacts where updated_at > now() - interval '7 days'`,
    sql<{ at: string | null }>`select max(updated_at)::text as at from backup_jobs where status = 'done'`,
    memory(),
    statfs(process.cwd()).then((fs) => percent(fs.blocks - fs.bavail, fs.blocks), () => null),
  ]);
  return {
    members: people?.members ?? 0, week: people?.week ?? 0, online: people?.online ?? 0, tickets: people?.tickets ?? 0,
    asked: work?.asked ?? 0, askedBefore: work?.before ?? 0, failed: work?.failed ?? 0, made: made?.n ?? 0, days,
    host: { cpu: percent(loadavg()[0] ?? 0, cpus().length), memory: ram, disk, uptime: Math.round(process.uptime()) },
    backupAt: backup?.at ?? null,
  };
}
