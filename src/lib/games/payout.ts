/** Paying for play. The page never decides a sum by itself: it is checked here or replayed in the arena. */
export type GameSql = {
  query: <T = Record<string, unknown>>(text: string, params?: unknown[]) => Promise<T[]>;
};
export const STALL = { cap: 60, gap: 20_000, pays: [4, 6, 8, 10, 12] } as const;
export type GamePurse = { today: number; cap: number; balance: number; credited: boolean; receipt?: "duplicate" };

export function stallClaim(input: unknown): { amount: number; ticket: string } {
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const amount = typeof raw.amount === "number" ? raw.amount : Number(raw.amount);
  if (!(STALL.pays as readonly number[]).includes(amount)) throw new Error("Такой выплаты нет");
  if (typeof raw.ticket !== "string" || !/^[a-z0-9]{8,16}$/.test(raw.ticket)) throw new Error("Неверный номер награды");
  return { amount, ticket: raw.ticket };
}

export async function readPurse(sql: GameSql, userId: string, game: string, cap: number): Promise<GamePurse> {
  const [row] = await sql.query<{ today: number; balance: number }>(
    `select coalesce((select sum(amount) from game_payouts where user_id = $1 and game = $2 and created_at > now() - interval '24 hours'),0)::int as today,
      coalesce((select balance from wallets where user_id = $1),0)::int as balance`,
    [userId, game],
  );
  return { today: Number(row?.today || 0), balance: Number(row?.balance || 0), cap, credited: false };
}

/** Serializes every payout of one person. Keeps the established first-wallet grant. */
export async function lockWallet(sql: GameSql, userId: string) {
  await sql.query(`insert into wallets (user_id,balance,last_grant_at) values ($1,1000,now()) on conflict (user_id) do nothing`, [userId]);
  await sql.query(`select user_id from wallets where user_id = $1 for update`, [userId]);
}

/** Inside a transaction, after lockWallet. The id makes a repeated payout impossible. */
export async function credit(sql: GameSql, userId: string, pay: { id: string; game: string; amount: number; note: string }): Promise<boolean> {
  if (pay.amount < 1) return false;
  const saved = await sql.query(
    `insert into game_payouts (id,user_id,amount,game) values ($1,$2,$3,$4) on conflict (id) do nothing returning id`,
    [pay.id, userId, pay.amount, pay.game],
  );
  if (!saved.length) return false;
  await sql.query(`update wallets set balance = balance + $2 where user_id = $1`, [userId, pay.amount]);
  await sql.query(`insert into wallet_transfers (id,from_id,to_id,amount,note) values ($1,null,$2,$3,$4)`, [`${pay.game}-${pay.id}`, userId, pay.amount, pay.note]);
  return true;
}

/** The stall keeps its table on the device, so it lives on small fixed sums, a pause and a daily cap. */
export async function settleStall(sql: GameSql, userId: string, raw: unknown): Promise<GamePurse> {
  const { amount, ticket } = stallClaim(raw);
  await lockWallet(sql, userId);
  const [old] = await sql.query<{ user_id: string; game: string; amount: number }>(`select user_id,game,amount from game_payouts where id = $1`, [ticket]);
  const before = await readPurse(sql, userId, "stall", STALL.cap);
  if (old) {
    if (old.user_id !== userId || old.game !== "stall" || Number(old.amount) !== amount) throw new Error("Номер награды уже использован");
    return { ...before, receipt: "duplicate" };
  }
  const [recent] = await sql.query<{ cooling: boolean }>(
    `select exists(select 1 from game_payouts where user_id = $1 and game = 'stall' and created_at > now() - ($2::int * interval '1 millisecond')) as cooling`,
    [userId, STALL.gap],
  );
  if (recent?.cooling) throw new Error("Подождите немного перед следующей наградой");
  if (before.today + amount > STALL.cap) throw new Error("Лимит наград за последние 24 часа исчерпан. Можно продолжать играть без начислений.");
  const credited = await credit(sql, userId, { id: ticket, game: "stall", amount, note: "Прилавок" });
  return { ...(await readPurse(sql, userId, "stall", STALL.cap)), credited };
}
