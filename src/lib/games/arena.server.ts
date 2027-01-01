import { randomInt, randomUUID } from "node:crypto";
import { credit, lockWallet, type GameSql } from "./payout.ts";
import { DAILY_GAMES, DAILY_TRIES, DAY_CAP, dailyPoints, dayKey, dayNumber, extendStreak, LEAGUE_MIN_PLAYERS, leaguePay, liveStreak, PRIZES, QUEST_MIN, QUESTS, runPrize, shiftDay, streakPay, weekStart, type DailyGame, type QuestId, type Streak } from "./rewards.ts";
import { replayRun, type RunGame } from "./run.ts";

const NOTES: Record<RunGame, string> = { snake: "Змейка", mine: "Сапёр", tiles: "2048", garden: "Звёздный сад", blocks: "Орбитальные блоки", slide: "Пятнашки" };
export type Reward = { kind: "run" | "streak" | "quest" | "league"; quest?: QuestId; amount: number };
export type Leader = { place: number; id: string; name: string; image: string | null; score: number; me: boolean };
export type ArenaView = {
  day: string; game: DailyGame; endsAt: number; triesLeft: number; best: number | null; points: number;
  streak: Streak & { next: number; doneToday: boolean };
  quests: { id: QuestId; now: number; goal: number; pay: number; done: boolean }[];
  today: Leader[]; week: Leader[]; weekEndsAt: number; players: number;
  prize: { place: number; amount: number } | null;
  earned: number; cap: number; perGame: Partial<Record<string, number>>; balance: number;
};
export type RunResult = { score: number; won: boolean; points: number | null; best: boolean; rewards: Reward[]; capped: boolean; view: ArenaView };

export class ArenaError extends Error {}

/** The first player of the day draws the shared round; nobody can know it before. */
export async function dayRound(sql: GameSql, day: string, hidden: readonly string[] = []): Promise<{ game: DailyGame; seed: number }> {
  const read = () => sql.query<{ game: DailyGame; seed: string | number }>(`select game, seed from game_days where day = $1::date`, [day]);
  let [row] = await read();
  if (!row) {
    const open = DAILY_GAMES.filter((game) => !hidden.includes(game)), pick = open.length ? open : DAILY_GAMES;
    await sql.query(`insert into game_days (day, game, seed) values ($1::date, $2, $3) on conflict (day) do nothing`, [day, pick[dayNumber(day) % pick.length], randomInt(1, 2 ** 32 - 1)]);
    [row] = await read();
  }
  if (!row) throw new ArenaError("Забег дня не открылся");
  return { game: row.game, seed: Number(row.seed) };
}

export async function startRun(sql: GameSql, userId: string, ask: { game?: RunGame; daily: boolean }, now = Date.now()): Promise<{ id: string; game: RunGame; seed: number }> {
  const day = dayKey(now);
  const id = randomUUID();
  if (!ask.daily) {
    if (!ask.game) throw new ArenaError("Игра не найдена");
    const seed = randomInt(1, 2 ** 32 - 1);
    // Unfinished rounds of the past days are of no use to anyone.
    await sql.query(`delete from game_runs where user_id = $1 and finished_at is null and day is null and started_at < now() - interval '1 day'`, [userId]);
    await sql.query(`insert into game_runs (id, user_id, game, seed) values ($1, $2, $3, $4)`, [id, userId, ask.game, seed]);
    return { id, game: ask.game, seed };
  }
  const round = await dayRound(sql, day);
  await lockWallet(sql, userId);
  // The seed is known once the round opens, so an abandoned try is spent too.
  const [used] = await sql.query<{ n: number }>(`select count(*)::int as n from game_runs where user_id = $1 and day = $2::date`, [userId, day]);
  if (Number(used?.n ?? 0) >= DAILY_TRIES) throw new ArenaError("Попытки на сегодня закончились. Новый забег завтра.");
  await sql.query(`insert into game_runs (id, user_id, game, seed, day) values ($1, $2, $3, $4, $5::date)`, [id, userId, round.game, round.seed, day]);
  return { id, ...round };
}

async function readStreak(sql: GameSql, userId: string): Promise<Streak> {
  const [row] = await sql.query<{ days: number; best: number; freezes: number; last_day: string | null }>(`select days, best, freezes, last_day::text as last_day from game_streaks where user_id = $1`, [userId]);
  return { days: Number(row?.days ?? 0), best: Number(row?.best ?? 0), freezes: Number(row?.freezes ?? 0), lastDay: row?.last_day ?? null };
}

async function questState(sql: GameSql, userId: string, day: string) {
  const [row] = await sql.query<{ runs: number; games: number; points: number }>(
    `select count(*) filter (where day = $2::date)::int as runs, count(distinct game)::int as games, coalesce(max(points) filter (where day = $2::date), 0)::int as points
     from game_runs where user_id = $1 and finished_at >= $2::date::timestamp at time zone 'UTC' and finished_at < ($2::date + 1)::timestamp at time zone 'UTC' and score >= coalesce(($3::jsonb ->> game)::int, 1)`,
    [userId, day, JSON.stringify(QUEST_MIN)],
  );
  const now: Record<QuestId, number> = { daily: Number(row?.runs ?? 0), variety: Number(row?.games ?? 0), points: Number(row?.points ?? 0) };
  return QUESTS.map((quest) => ({ ...quest, now: Math.min(quest.goal, now[quest.id]), done: now[quest.id] >= quest.goal }));
}

export async function finishRun(sql: GameSql, userId: string, id: string, log: string, now = Date.now()): Promise<RunResult> {
  await lockWallet(sql, userId);
  const [run] = await sql.query<{ game: RunGame; seed: string | number; day: string | null; finished: boolean; ms: number }>(
    `select game, seed, day::text as day, finished_at is not null as finished, (extract(epoch from now() - started_at) * 1000)::float8 as ms from game_runs where id = $1 and user_id = $2 for update`,
    [id, userId],
  );
  if (!run) throw new ArenaError("Раунд не найден");
  if (run.finished) throw new ArenaError("Этот раунд уже засчитан");
  const seen = replayRun(run.game, Number(run.seed), log);
  if (!seen || Number(run.ms) < seen.leastMs) throw new ArenaError("Раунд не прошёл проверку");
  const today = dayKey(now);
  // A daily round finished after midnight still belongs to its own day, and only that day or the next.
  const daily = run.day && run.day >= shiftDay(today, -1) ? run.day : null;
  const points = daily ? dailyPoints(run.game as DailyGame, seen.score) : null;
  const [before] = daily ? await sql.query<{ best: number | null }>(`select max(score)::int as best from game_runs where user_id = $1 and day = $2::date and finished_at is not null`, [userId, daily]) : [];
  await sql.query(`update game_runs set finished_at = now(), score = $2, points = $3, moves = $4 where id = $1`, [id, seen.score, points, seen.moves]);

  const rewards: Reward[] = [];
  const give = async (reward: Reward, key: string, game: string, note: string) => {
    if (await credit(sql, userId, { id: key, game, amount: reward.amount, note })) rewards.push(reward);
  };
  const prize = runPrize(run.game, seen.score, seen.won);
  let capped = false;
  if (prize) {
    const [spent] = await sql.query<{ game: number; total: number }>(
      `select coalesce(sum(amount) filter (where game = $2), 0)::int as game, coalesce(sum(amount) filter (where game = any($3::text[])), 0)::int as total
       from game_payouts where user_id = $1 and created_at > now() - interval '24 hours'`,
      [userId, run.game, Object.keys(PRIZES)],
    );
    const room = Math.min(PRIZES[run.game].cap - Number(spent?.game ?? 0), DAY_CAP - Number(spent?.total ?? 0));
    capped = room < prize;
    if (room > 0) await give({ kind: "run", amount: Math.min(prize, room) }, id, run.game, NOTES[run.game]);
  }
  if (daily === today && seen.score > 0) {
    const old = await readStreak(sql, userId);
    const next = extendStreak(old, today);
    if (next !== old) {
      await sql.query(
        `insert into game_streaks (user_id, days, best, freezes, last_day) values ($1, $2, $3, $4, $5::date)
         on conflict (user_id) do update set days = excluded.days, best = excluded.best, freezes = excluded.freezes, last_day = excluded.last_day`,
        [userId, next.days, next.best, next.freezes, today],
      );
      await give({ kind: "streak", amount: streakPay(next.days) }, `streak-${today}-${userId}`, "streak", `Серия: ${next.days} дн.`);
    }
  }
  for (const quest of await questState(sql, userId, today)) {
    if (quest.done) await give({ kind: "quest", quest: quest.id, amount: quest.pay }, `quest-${quest.id}-${today}-${userId}`, "quest", "Задание дня");
  }
  return { score: seen.score, won: seen.won, points, best: Boolean(daily) && seen.score > Number(before?.best ?? 0), rewards, capped, view: await readArena(sql, userId, now) };
}

type Rank = { id: string; name: string | null; image: string | null; score: number; place: number; players: number };
const leaders = (rows: Rank[], userId: string): Leader[] => rows.map((row) => ({ place: Number(row.place), id: row.id, name: row.name || "Участник", image: row.image, score: Number(row.score), me: row.id === userId }));

/** The top and the reader's own line, wherever it is. A tie goes to whoever got there first. */
async function ranking(sql: GameSql, userId: string, from: string, to: string, by: "score" | "points"): Promise<Rank[]> {
  return sql.query<Rank>(
    `with best as (
       select distinct on (user_id, day) user_id, day, ${by} as value, finished_at from game_runs
       where day >= $2::date and day <= $3::date and finished_at is not null and score > 0
       order by user_id, day, ${by} desc, finished_at
     ), total as (
       select b.user_id, sum(b.value)::int as score, max(b.finished_at) as at from best b
       where not exists (select 1 from members m where m.user_id = b.user_id and m.banned_at is not null) group by b.user_id
     ), placed as (
       select user_id, score, (row_number() over (order by score desc, at, user_id))::int as place, (count(*) over ())::int as players from total
     )
     select p.user_id as id, u.name, u.image, p.score, p.place, p.players from placed p join "user" u on u.id = p.user_id
     where p.place <= 10 or p.user_id = $1 order by p.place`,
    [userId, from, to],
  );
}

export async function readArena(sql: GameSql, userId: string, now = Date.now()): Promise<ArenaView> {
  const day = dayKey(now);
  const monday = weekStart(day);
  const round = await dayRound(sql, day);
  const [mine] = await sql.query<{ tries: number; best: number | null; points: number }>(
    `select count(*)::int as tries, max(score)::int as best, coalesce(max(points), 0)::int as points from game_runs where user_id = $1 and day = $2::date`, [userId, day]);
  const paid = await sql.query<{ game: string; sum: number }>(`select game, sum(amount)::int as sum from game_payouts where user_id = $1 and created_at > now() - interval '24 hours' group by game`, [userId]);
  const [wallet] = await sql.query<{ balance: number }>(`select balance::int as balance from wallets where user_id = $1`, [userId]);
  const streak = liveStreak(await readStreak(sql, userId), day);
  const today = await ranking(sql, userId, day, day, "score");
  const week = await ranking(sql, userId, monday, day, "points");
  const perGame = Object.fromEntries(paid.map((row) => [row.game, Number(row.sum)]));
  return {
    day, game: round.game, endsAt: (dayNumber(day) + 1) * 86_400_000,
    triesLeft: Math.max(0, DAILY_TRIES - Number(mine?.tries ?? 0)), best: mine?.best == null ? null : Number(mine.best), points: Number(mine?.points ?? 0),
    streak: { ...streak, next: streakPay(streak.lastDay === day ? streak.days + 1 : extendStreak(streak, day).days), doneToday: streak.lastDay === day },
    quests: await questState(sql, userId, day),
    today: leaders(today, userId), week: leaders(week, userId), weekEndsAt: (dayNumber(monday) + 7) * 86_400_000, players: Number(today[0]?.players ?? 0),
    prize: await leaguePrize(sql, userId, monday),
    earned: Object.keys(PRIZES).reduce((sum, game) => sum + (perGame[game] ?? 0), 0), cap: DAY_CAP, perGame, balance: Number(wallet?.balance ?? 0),
  };
}

const leagueKey = (monday: string, userId: string) => `league-${monday}-${userId}`;

/** Last week's prize that is still waiting for this person. */
async function leaguePrize(sql: GameSql, userId: string, monday: string): Promise<{ place: number; amount: number } | null> {
  const from = shiftDay(monday, -7);
  const [taken] = await sql.query(`select id from game_payouts where id = $1`, [leagueKey(from, userId)]);
  if (taken) return null;
  const mine = (await ranking(sql, userId, from, shiftDay(monday, -1), "points")).find((row) => row.id === userId);
  // Two people cannot take turns collecting the prizes of an empty league.
  if (!mine || Number(mine.players) < LEAGUE_MIN_PLAYERS) return null;
  const amount = leaguePay(Number(mine.place));
  return amount ? { place: Number(mine.place), amount } : null;
}

export async function claimLeague(sql: GameSql, userId: string, now = Date.now()): Promise<ArenaView> {
  const monday = weekStart(dayKey(now));
  await lockWallet(sql, userId);
  const prize = await leaguePrize(sql, userId, monday);
  if (!prize) throw new ArenaError("Приз уже забран");
  await credit(sql, userId, { id: leagueKey(shiftDay(monday, -7), userId), game: "league", amount: prize.amount, note: `Лига: ${prize.place} место` });
  return readArena(sql, userId, now);
}
