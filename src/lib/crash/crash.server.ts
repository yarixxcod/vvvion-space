import { createHash } from "node:crypto";
import { getSql } from "@/lib/db";

const KINDS = ["crash", "anr", "native"] as const;
const line = (value: unknown, size: number) => (typeof value === "string" ? value.replace(/[^\p{L}\p{N} .,:;()$#<>_/+=@-]+/gu, " ").replace(/ +/g, " ").trim().slice(0, size) : "");
export type CrashRow = { mark: string; version: string; kind: string; place: string; trace: string; device: string; system: string; times: number; lastAt: string };

/** The app sends the names of the code and the phone only. The same place in the code is one line with a counter. */
export async function keepCrash(body: Record<string, unknown>): Promise<boolean> {
  const version = line(body.version, 24), kind = KINDS.find((item) => item === body.kind);
  const trace = (typeof body.trace === "string" ? body.trace : "").split("\n").slice(0, 80).map((row) => line(row, 220)).filter(Boolean).join("\n").slice(0, 9_000);
  if (!/^\d+\.\d+\.\d+/.test(version) || !kind || !trace) return false;
  // Line numbers move with every version; the names of methods mostly do not.
  const own = trace.split("\n").filter((row) => row.includes("space.vvvion")), place = (own[0] ?? trace.split("\n")[1] ?? trace.split("\n")[0] ?? "").replace(/^at /, "").slice(0, 200);
  const mark = createHash("sha256").update(kind + trace.split("\n").slice(0, 6).join("\n").replace(/:\d+/g, "")).digest("hex").slice(0, 24);
  const sql = await getSql();
  await sql`insert into app_crashes (mark, version, kind, place, trace, device, system) values (${mark}, ${version}, ${kind}, ${place}, ${trace}, ${line(body.device, 80)}, ${line(body.system, 40)})
    on conflict (mark, version) do update set times = app_crashes.times + 1, last_at = now(), device = excluded.device, system = excluded.system`;
  await sql`delete from app_crashes where last_at < now() - interval '90 days'`;
  return true;
}
export async function crashRows(): Promise<CrashRow[]> {
  const sql = await getSql();
  return sql<CrashRow>`select mark, version, kind, place, trace, device, system, times, last_at::text as "lastAt" from app_crashes order by last_at desc limit 100`;
}
export async function clearCrash(mark: string): Promise<void> { const sql = await getSql(); await sql`delete from app_crashes where mark = ${mark}`; }
