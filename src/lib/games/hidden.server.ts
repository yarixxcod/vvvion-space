import { getSql } from "@/lib/db";
import { assertActive } from "@/lib/social/access";
import { GAME_IDS, type GameId } from "./game-ids";

export class GameClosed extends Error {}
export async function hiddenGames(): Promise<GameId[]> { const sql = await getSql(); return (await sql<{ id: string }>`select id from hidden_games`).map((row) => row.id).filter((id): id is GameId => (GAME_IDS as readonly string[]).includes(id)); }
/** What this person may see: an administrator goes on testing a game that is hidden from the others. */
export async function shownFor(userId: string): Promise<{ hidden: GameId[]; admin: boolean }> { const [hidden, access] = await Promise.all([hiddenGames(), assertActive(userId)]); return { hidden, admin: access.role === "admin" }; }
/** Asked before every move that costs or pays: hiding the card alone would leave the address open. */
export async function assertGameOpen(userId: string, id: string): Promise<void> {
  const { hidden, admin } = await shownFor(userId);
  if (!admin && (hidden as string[]).includes(id)) throw new GameClosed("Эта игра сейчас на доработке. Загляните позже");
}
/** The round of the day is drawn from the games everyone can see. */
export async function openDay() { const [{ dayRound }, { dayKey }, sql, hidden] = await Promise.all([import("./arena.server"), import("./rewards"), getSql(), hiddenGames()]); return dayRound(sql, dayKey(Date.now()), hidden); }
export async function assertRunOpen(userId: string, ask: { daily?: unknown; game?: unknown }): Promise<void> {
  if (ask.daily === true) await assertGameOpen(userId, (await openDay()).game);
  else if (typeof ask.game === "string") await assertGameOpen(userId, ask.game);
}
export async function hideGame(adminId: string, id: unknown, hide: boolean): Promise<GameId[]> {
  if (!(GAME_IDS as readonly unknown[]).includes(id)) throw new Error("Игра не найдена");
  const sql = await getSql();
  if (hide) await sql`insert into hidden_games (id, hidden_by) values (${id as string}, ${adminId}) on conflict (id) do nothing`; else await sql`delete from hidden_games where id = ${id as string}`;
  return hiddenGames();
}
