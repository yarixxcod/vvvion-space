import { act, DAY_VUB, freshCareer, readActs, readCareer, settle, stageOf, type Act, type Career } from "./career.ts";
import { credit, lockWallet, type GameSql } from "../games/payout.ts";

export type CareerLeader = { place: number; id: string; name: string; image: string | null; stage: number; branches: number; me: boolean };
export type CareerView = {
  state: Career; /** The clock of the server: the page counts by it. */ now: number;
  /** Vubli that this very request brought. */ vub: number;
  /** What the team brought while nobody looked. */ away: number; awayFor: number;
};
export type CareerAsk = { batch: string; taps: number; acts: Act[] };

/** Nothing the page sends is taken as a sum: only how many taps there were and what was pressed. */
export function careerAsk(input: unknown): CareerAsk {
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  if (typeof raw.batch !== "string" || !/^[a-z0-9]{8,32}$/.test(raw.batch)) throw new Error("Неверный номер хода");
  const taps = Number(raw.taps);
  return { batch: raw.batch, taps: Number.isSafeInteger(taps) && taps > 0 ? Math.min(taps, 10_000) : 0, acts: readActs(raw.acts) };
}

/** Inside a transaction. */
export async function playCareer(sql: GameSql, userId: string, ask: CareerAsk | null, now = Date.now()): Promise<CareerView> {
  await sql.query(`insert into game_careers (user_id, state) values ($1, $2::jsonb) on conflict (user_id) do nothing`, [userId, JSON.stringify(freshCareer(now))]);
  const [row] = await sql.query<{ state: unknown; batch: string }>(`select state, batch from game_careers where user_id = $1 for update`, [userId]);
  const old = readCareer(row?.state, now);
  const repeated = ask !== null && row?.batch === ask.batch;
  let state = settle(old, now, 0);
  const awayFor = now - old.at, away = state.total - old.total;
  let vub = 0;
  if (ask && !repeated) {
    state = settle(old, now, ask.taps);
    const paid: { id: string; amount: number; note: string }[] = [];
    for (const one of ask.acts) {
      const next = act(state, one, now);
      if (!next) continue;
      state = next;
      // The ids hold no city: every place on the ladder pays once in a lifetime.
      if (one.t === "up") paid.push({ id: `career-stage-${state.stage}-${userId}`, amount: stageOf(state).vub, note: `Карьера: ${stageOf(state).name.ru}` });
      if (one.t === "day") paid.push({ id: `career-day-${state.day}-${userId}`, amount: DAY_VUB, note: "Карьера: план смены" });
    }
    if (paid.length) await lockWallet(sql, userId);
    for (const one of paid) if (await credit(sql, userId, { ...one, game: "career" })) vub += one.amount;
  }
  await sql.query(`update game_careers set state = $2::jsonb, batch = $3, stage = $4, branches = $5, total = $6, updated_at = now() where user_id = $1`, [userId, JSON.stringify(state), ask?.batch ?? row?.batch ?? "", state.stage, state.branches, state.total]);
  return { state, now, vub, away: awayFor > 60_000 ? away : 0, awayFor };
}

export async function careerLeaders(sql: GameSql, userId: string): Promise<CareerLeader[]> {
  const rows = await sql.query<{ place: number; id: string; name: string | null; image: string | null; stage: number; branches: number }>(
    `with placed as (
       select c.user_id, c.stage, c.branches, (row_number() over (order by c.branches desc, c.stage desc, c.total desc, c.user_id))::int as place from game_careers c
       where c.total > 0 and not exists (select 1 from members m where m.user_id = c.user_id and m.banned_at is not null)
     )
     select p.place, u.id, u.name, u.image, p.stage, p.branches from placed p join "user" u on u.id = p.user_id where p.place <= 10 or p.user_id = $1 order by p.place`,
    [userId],
  );
  return rows.map((row) => ({ place: Number(row.place), id: row.id, name: row.name || "Участник", image: row.image, stage: Number(row.stage), branches: Number(row.branches), me: row.id === userId }));
}
