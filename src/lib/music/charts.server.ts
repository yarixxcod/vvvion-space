import { getSql } from "@/lib/db";
import { catalogRows } from "./catalog.server";
import type { ListSong } from "./list-core";

/** A song is heard after half a minute, or after half of a short one. */
export const HEARD_MS = 30_000;
/** One person lifts a song in the chart at most this many times a day. */
const A_DAY = 5;
export type ChartSong = ListSong & { plays: number; /** How far it went up since the week before; null: new in the chart. */ move: number | null };

export async function countListen(userId: string, src: string): Promise<void> {
  const id = /^\/api\/music\/([A-Za-z0-9_-]{8,80})$/.exec(src)?.[1];
  if (!id) return;
  const sql = await getSql();
  await sql`insert into music_play_days (entry_id, day, user_id) select entry_id, current_date, ${userId} from music_catalog where entry_id = ${id}
    on conflict (entry_id, day, user_id) do update set times = music_play_days.times + 1`;
  if (kept) kept.counts.set(src, (kept.counts.get(src) ?? 0) + 1);
}
/** The sums of all listens are not added up again for every opened list: a new listen joins what is kept here. */
let kept: { at: number; counts: Map<string, number> } | null = null, asking: Promise<Map<string, number>> | null = null;
const COUNTS_MS = process.env.NODE_ENV === "production" ? 5 * 60_000 : 0;
export async function playCounts(): Promise<Map<string, number>> {
  if (kept && Date.now() - kept.at < COUNTS_MS) return kept.counts;
  asking ??= readCounts().then((counts) => { kept = { at: Date.now(), counts }; return counts; }).finally(() => { asking = null; });
  return asking;
}
/** Listens of every song for all time. What was heard before the chart existed counts too. */
async function readCounts(): Promise<Map<string, number>> {
  const sql = await getSql();
  const rows = await sql<{ src: string; n: number }>`select src, sum(n)::int as n from (
      select '/api/music/' || entry_id as src, sum(times) as n from music_play_days group by entry_id
      union all select p.src, sum(greatest(p.times - coalesce(d.n, 0), 0)) from music_plays p
        left join (select user_id, '/api/music/' || entry_id as src, sum(times) as n from music_play_days group by user_id, entry_id) d on d.user_id = p.user_id and d.src = p.src
        where p.src like '/api/music/%' group by p.src) every group by src`;
  return new Map(rows.map((row) => [row.src, Number(row.n)]));
}
/** The chart of the last seven days and the one of all time. */
export async function musicCharts(): Promise<{ week: ChartSong[]; all: ChartSong[] }> {
  const sql = await getSql();
  const [tracks, counts, days] = await Promise.all([catalogRows(), playCounts(), sql<{ src: string; now: number; was: number }>`
    select '/api/music/' || entry_id as src, sum(least(times, ${A_DAY})) filter (where day > current_date - 7)::int as now, sum(least(times, ${A_DAY})) filter (where day <= current_date - 7)::int as was
    from music_play_days where day > current_date - 14 group by entry_id`]);
  const songs = new Map(tracks.map(({ src, file, title, artist }) => [src, { src, file, title, artist }]));
  const order = (key: "now" | "was") => days.filter((row) => Number(row[key]) > 0 && songs.has(row.src)).sort((a, b) => Number(b[key]) - Number(a[key]) || (counts.get(b.src) ?? 0) - (counts.get(a.src) ?? 0) || (a.src < b.src ? -1 : 1));
  const before = new Map(order("was").map((row, at) => [row.src, at]));
  return {
    week: order("now").slice(0, 50).map((row, at) => ({ ...songs.get(row.src)!, plays: Number(row.now), move: before.has(row.src) ? before.get(row.src)! - at : null })),
    all: [...counts].filter(([src, n]) => n > 0 && songs.has(src)).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 50).map(([src, plays]) => ({ ...songs.get(src)!, plays, move: 0 })),
  };
}
