import { credit, lockWallet, type GameSql } from "../games/payout.ts";
import { CHAPTERS, cleanLook, costOf, DRESSES, ENDINGS, PAYS, replay, titleOf, WINS, type Look, type Story } from "./novella.ts";

export type NovellaView = { save: { picks: string[]; at: number } | null; look: Look; adult: boolean; owned: string[]; wins: string[]; endings: string[]; chapters: number; balance: number; /** Vubli that this very request brought. */ vub: number };
type Row = { picks: unknown; at: number; look: unknown; adult: boolean; owned: string[]; wins: string[]; endings: string[]; chapters: number };

const words = (value: unknown, most: number): string[] | null => Array.isArray(value) && value.length <= most && value.every((one) => typeof one === "string" && /^[\w-]{1,24}$/.test(one)) ? (value as string[]) : null;
const parsed = (value: unknown): unknown => { if (typeof value !== "string") return value; try { return JSON.parse(value); } catch { return null; } };

async function rowOf(sql: GameSql, userId: string): Promise<Row> {
  await sql.query(`insert into game_novellas (user_id) values ($1) on conflict (user_id) do nothing`, [userId]);
  const [row] = await sql.query<Row>(`select picks, at, look, adult, owned, wins, endings, chapters from game_novellas where user_id = $1 for update`, [userId]);
  return row!;
}
async function view(sql: GameSql, userId: string, row: Row, vub = 0): Promise<NovellaView> {
  const [purse] = await sql.query<{ balance: number }>(`select balance from wallets where user_id = $1`, [userId]);
  const picks = words(parsed(row.picks), 400) ?? [];
  return { save: picks.length || row.at >= 0 ? { picks, at: Number(row.at) } : null, look: cleanLook(parsed(row.look)), adult: row.adult, owned: row.owned, wins: row.wins, endings: row.endings, chapters: Number(row.chapters), balance: Number(purse?.balance ?? 0), vub };
}

/** Inside a transaction. */
export async function openNovella(sql: GameSql, userId: string): Promise<NovellaView> {
  // The first wallet comes with its grant, as in every other game.
  await sql.query(`insert into wallets (user_id,balance,last_grant_at) values ($1,1000,now()) on conflict (user_id) do nothing`, [userId]);
  return view(sql, userId, await rowOf(sql, userId));
}

/** Nothing here is taken on trust: the road is walked again, and only what it really passes is paid, once in a lifetime. */
export async function keepNovella(sql: GameSql, userId: string, story: Story, input: Record<string, unknown>): Promise<NovellaView> {
  const row = await rowOf(sql, userId);
  if (input.look !== undefined) row.look = cleanLook(input.look);
  if (input.adult === true) row.adult = true;
  let vub = 0;
  if (input.picks !== undefined) {
    if (!row.adult) throw new Error("Эта история для взрослых. Подтвердите, что вам есть 18 лет");
    const picks = words(input.picks, 400), at = Number(input.at);
    if (!picks || !Number.isSafeInteger(at) || at < -1) throw new Error("Сохранение повреждено");
    const play = at === -1 && !picks.length ? null : replay(story, picks, row.owned, at);
    if (at !== -1 && !play) throw new Error("Сохранение не сошлось с сюжетом");
    const paid: { id: string; amount: number; note: string }[] = [];
    if (play) {
      const passed = play.done ? CHAPTERS : Math.max(0, play.chapter - 1);
      for (let n = Number(row.chapters) + 1; n <= passed; n += 1) paid.push({ id: `novella-chapter-${n}-${userId}`, amount: PAYS.chapter, note: `Белая ночь: глава ${n}` });
      row.chapters = Math.max(Number(row.chapters), passed);
      for (const win of play.wins) if (WINS.includes(win) && !row.wins.includes(win)) { row.wins = [...row.wins, win]; paid.push({ id: `novella-win-${win}-${userId}`, amount: PAYS.wins[win]!, note: "Белая ночь: достижение" }); }
      if (play.done && play.ending && !row.endings.includes(play.ending)) {
        if (!row.endings.length) paid.push({ id: `novella-finish-${userId}`, amount: PAYS.finish, note: "Белая ночь: история пройдена" });
        row.endings = [...row.endings, play.ending];
        paid.push({ id: `novella-ending-${play.ending}-${userId}`, amount: PAYS.ending, note: "Белая ночь: новая концовка" });
        if (ENDINGS.every((one) => row.endings.includes(one))) paid.push({ id: `novella-all-${userId}`, amount: PAYS.all, note: "Белая ночь: все концовки" });
      }
      row.at = play.at;
    } else row.at = -1;
    row.picks = picks;
    if (paid.length) await lockWallet(sql, userId);
    for (const one of paid) if (await credit(sql, userId, { ...one, game: "novella" })) vub += one.amount;
  }
  await sql.query(`update game_novellas set picks = $2::jsonb, at = $3, look = $4::jsonb, adult = $5, wins = $6::text[], endings = $7::text[], chapters = $8, updated_at = now() where user_id = $1`,
    [userId, JSON.stringify(parsed(row.picks) ?? []), row.at, JSON.stringify(cleanLook(parsed(row.look))), row.adult, row.wins, row.endings, row.chapters]);
  return view(sql, userId, row, vub);
}

/** The price is read from the story, never from the page. Bought twice, it is paid once. */
export async function buyNovella(sql: GameSql, userId: string, story: Story, id: unknown): Promise<NovellaView> {
  const item = typeof id === "string" && /^[\w-]{1,24}$/.test(id) ? id : "", cost = costOf(story, item);
  if (!cost) throw new Error("Такой покупки нет");
  const row = await rowOf(sql, userId);
  if (!row.owned.includes(item)) {
    await lockWallet(sql, userId);
    const paid = await sql.query(`update wallets set balance = balance - $2 where user_id = $1 and balance >= $2 returning balance`, [userId, cost]);
    if (!paid.length) throw new Error(`Не хватает вублей: нужно ${cost}`);
    row.owned = [...row.owned, item];
    await sql.query(`update game_novellas set owned = $2::text[], updated_at = now() where user_id = $1`, [userId, row.owned]);
    const note = item.startsWith("wear-") ? `Белая ночь: ${{ emerald: "изумрудный шёлк", velvet: "чёрный бархат", lace: "вишнёвое кружево" }[item.slice(5)] ?? "наряд"}` : `Белая ночь: ${titleOf(story, item)}`;
    await sql.query(`insert into wallet_transfers (id,from_id,to_id,amount,note) values ($1,$2,null,$3,$4)`, [`novella-buy-${item}-${userId}`, userId, cost, note.slice(0, 120)]);
  }
  return view(sql, userId, row);
}
export const novellaShop = Object.fromEntries(Object.entries(DRESSES).map(([id, one]) => [id, one.cost]));
