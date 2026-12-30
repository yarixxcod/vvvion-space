import { getSql, withTransaction } from "@/lib/db";
import { loadPrices } from "@/lib/social/prices";
import {
  careDay, FALL_PER_HOUR, FAVORITES, foodCost, foodOf, FOODS, FULL_JOY, GOOD_JOY, goodDay, joyNow, joyOf, MARKS, moodOf, MOST_IN_STOCK, PATH_DAYS, petName, placeOf,
  PREMIUM_REST_DAYS, START_JOY, streakNow, STROKE_JOY, STROKES, treatOf, type FoodId, type PetMood,
} from "./pet-core.ts";

import { dropLook, lookDrawing, lookWorn, wearLook, type PetLook } from "./look.server.ts";

type Sql = Awaited<ReturnType<typeof getSql>>;
type Row = {
  name: string; joy: number; joy_ms: string | number; last_food: string | null; streak: number; best: number; rests: number; run: number; care_day: string | null; fed_day: string | null;
  stroke_day: string | null; strokes: number; treat_day: string | null; fed_total: number; premium_ms: string | number | null; remind: boolean;
};
const COLUMNS = `name, joy, floor(extract(epoch from joy_at) * 1000)::bigint as joy_ms, last_food, streak, best, rests, run, care_day::text as care_day, fed_day::text as fed_day,
  stroke_day::text as stroke_day, strokes, treat_day::text as treat_day, fed_total, floor(extract(epoch from premium_at) * 1000)::bigint as premium_ms, remind`;

export type PetGift = { day: number; vubli: number; premiumDays: number; badge: string | null };
export type PetState = {
  face: string; name: string; joy: number; mood: PetMood; good: number; full: boolean; fallPerHour: number; favorite: FoodId; last: string | null;
  foods: { id: FoodId; price: number | null; joy: number; count: number }[];
  strokes: number; treat: FoodId | null; caredToday: boolean; fedToday: boolean;
  path: { day: number; days: number; streak: number; best: number; rests: number; marks: { day: number; vubli: number; premiumDays: number; badge: string | null; done: boolean }[] };
  remind: boolean; verified: boolean; balance: number;
  /** The look drawn for this person, or null for the usual one of the face. */ look: PetLook | null;
  /** The look that is being drawn right now. */ drawing: string | null;
};
export type PetAnswer = PetState & { /** What the last action gave. */ gained?: number; gifts?: PetGift[] };

async function facts(sql: Sql, userId: string) {
  const [row] = await sql<{ face: string | null; verified: boolean | null; balance: number | null }>`
    select (select face from ai_settings where user_id = ${userId}) as face, (select "emailVerified" from "user" where id = ${userId}) as verified,
      (select balance::int from wallets where user_id = ${userId}) as balance`;
  return { face: row?.face ?? "pebble", verified: Boolean(row?.verified), balance: Number(row?.balance ?? 0) };
}
async function rowOf(sql: Sql, userId: string, hold = false): Promise<Row> {
  await sql`insert into pets (user_id, joy) values (${userId}, ${START_JOY}) on conflict (user_id) do nothing`;
  const [row] = await sql.query<Row>(`select ${COLUMNS} from pets where user_id = $1${hold ? " for update" : ""}`, [userId]);
  if (!row) throw new Error("Вион не найден");
  return row;
}

/** Whether the end of this round brings Premium: the mail is confirmed and the last one was long ago. */
const premiumOpen = (row: Row, verified: boolean, now: number) => verified && (row.premium_ms === null || now - Number(row.premium_ms) >= PREMIUM_REST_DAYS * 86_400_000);

export async function petState(userId: string, now = Date.now()): Promise<PetState> {
  const { ensureWallet } = await import("@/lib/social/bank");
  await ensureWallet(userId);
  const sql = await getSql();
  const [row, about, stock, prices, look, drawing] = await Promise.all([rowOf(sql, userId), facts(sql, userId), sql<{ food: string; count: number }>`select food, count from pet_food where user_id = ${userId}`, loadPrices(), lookWorn(sql, userId), lookDrawing(sql, userId)]);
  const today = careDay(now), joy = joyNow(Number(row.joy), Number(row.joy_ms), now), have = new Map(stock.map((item) => [item.food, Number(item.count)]));
  const streak = streakNow({ streak: row.streak, best: row.best, rests: row.rests, run: row.run, day: row.care_day }, today), day = placeOf(streak), withPremium = premiumOpen(row, about.verified, now);
  return {
    face: about.face, name: row.name, joy, mood: moodOf(joy), good: GOOD_JOY, full: joy >= FULL_JOY, fallPerHour: FALL_PER_HOUR, favorite: FAVORITES[about.face] ?? "cookie", last: row.last_food,
    foods: FOODS.map((food) => ({ id: food.id, price: prices.get(`food:${food.id}`) ?? null, joy: joyOf(food, about.face, row.last_food), count: have.get(food.id) ?? 0 })),
    strokes: row.stroke_day === today ? Math.max(0, STROKES - row.strokes) : STROKES, treat: row.treat_day === today ? null : treatOf(userId, today),
    caredToday: row.care_day === today, fedToday: row.fed_day === today,
    path: {
      day, days: PATH_DAYS, streak, best: row.best, rests: row.rests,
      marks: MARKS.map((mark) => {
        // The last mark of a round that is over keeps what it gave: Premium of today is not shown as vubles.
        const gave = mark.premiumDays > 0 && (withPremium || (day >= mark.day && row.premium_ms !== null && now - Number(row.premium_ms) < 3 * 86_400_000));
        return { day: mark.day, vubli: gave ? 0 : mark.vubli, premiumDays: gave ? mark.premiumDays : 0, badge: mark.badge, done: day >= mark.day };
      }),
    },
    remind: row.remind, verified: about.verified, balance: about.balance, look, drawing,
  };
}

/** The reward of a mark, once in a round: the key of the table does not let it be given twice. */
async function reward(sql: Sql, userId: string, row: Row, run: number, day: number, verified: boolean, now: number): Promise<PetGift | null> {
  const mark = MARKS.find((item) => item.day === day);
  if (!mark) return null;
  const premium = mark.premiumDays > 0 && premiumOpen(row, verified, now), vubli = premium ? 0 : mark.vubli, id = crypto.randomUUID();
  const given = await sql`insert into pet_rewards (id, user_id, run, mark, vubli, premium_days) values (${id}, ${userId}, ${run}, ${day}, ${vubli}, ${premium ? mark.premiumDays : 0}) on conflict (user_id, run, mark) do nothing returning id`;
  if (!given.length) return null;
  if (vubli) {
    const [purse] = await sql.query<{ balance: number }>("update wallets set balance = balance + $2 where user_id = $1 returning balance", [userId, vubli]);
    if (!purse) throw new Error("Кошелёк недоступен");
    await sql.query("insert into wallet_transfers (id, from_id, to_id, amount, note) values ($1, null, $2, $3, $4)", [`pet-${id}`, userId, vubli, `Вион: ${day} дней заботы`]);
    await sql.query(
      "insert into wallet_ledger (id, user_id, kind, bucket, amount, balance_after, idem_key, ref_type, ref_id) values ($1, $2, 'adjust', 'balance', $3, $4, $5, 'pet', $6)",
      [crypto.randomUUID(), userId, vubli, purse.balance, `pet:${run}:${day}`, id],
    );
  }
  if (premium) {
    await sql.query(
      `insert into premium_grants (user_id, until_at, source, granted_by, updated_at) values ($1, now() + $2 * interval '1 day', 'pet', null, now())
       on conflict (user_id) do update set until_at = greatest(premium_grants.until_at, now()) + $2 * interval '1 day', source = 'pet', granted_by = null, updated_at = now()`,
      [userId, mark.premiumDays],
    );
    await sql`update pets set premium_at = ${new Date(now).toISOString()}::timestamptz where user_id = ${userId}`;
  }
  return { day, vubli, premiumDays: premium ? mark.premiumDays : 0, badge: mark.badge };
}

/** After any change of joy: a good day is one with a meal and enough joy. */
async function settle(sql: Sql, userId: string, row: Row, joy: number, fed: boolean, verified: boolean, now: number): Promise<PetGift[]> {
  const today = careDay(now);
  if (!fed || joy < GOOD_JOY || row.care_day === today) return [];
  const next = goodDay({ streak: row.streak, best: row.best, rests: row.rests, run: row.run, day: row.care_day }, today);
  await sql`update pets set streak = ${next.streak}, best = ${next.best}, rests = ${next.rests}, run = ${next.run}, care_day = ${today}::date where user_id = ${userId}`;
  const gift = await reward(sql, userId, row, next.run, placeOf(next.streak), verified, now);
  return gift ? [gift] : [];
}

export async function petAct(userId: string, body: Record<string, unknown>, now = Date.now()): Promise<PetAnswer> {
  if (body.action === "look-wear") { await wearLook(userId, String(body.id ?? "")); return petState(userId, now); }
  if (body.action === "look-drop") { await dropLook(userId, String(body.id ?? "")); return petState(userId, now); }
  const today = careDay(now);
  const { ensureWallet } = await import("@/lib/social/bank");
  await ensureWallet(userId);
  const done = await withTransaction(async (sql): Promise<{ gained?: number; gifts?: PetGift[] }> => {
    // The row of the pet is held till the end: two taps at once are two meals one after another.
    const row = await rowOf(sql, userId, true);
    const joy = joyNow(Number(row.joy), Number(row.joy_ms), now), at = new Date(now).toISOString();
    if (body.action === "feed") {
      const food = foodOf(body.food);
      if (!food) throw new Error("Такой еды нет");
      if (joy >= FULL_JOY) throw new Error("Он сыт и доволен. Приходите попозже");
      const taken = await sql`update pet_food set count = count - 1 where user_id = ${userId} and food = ${food.id} and count > 0 returning count`;
      if (!taken.length) throw new Error("Это угощение закончилось");
      const { face, verified } = await facts(sql, userId), next = Math.min(100, joy + joyOf(food, face, row.last_food));
      await sql`update pets set joy = ${next}, joy_at = ${at}::timestamptz, last_food = ${food.id}, fed_day = ${today}::date, fed_total = fed_total + 1 where user_id = ${userId}`;
      return { gained: Math.round(next - joy), gifts: await settle(sql, userId, row, next, true, verified, now) };
    }
    if (body.action === "stroke") {
      const used = row.stroke_day === today ? row.strokes : 0;
      // A full pet gains nothing: the stroke is kept for later.
      if (used >= STROKES || joy >= FULL_JOY) return { gained: 0 };
      const next = Math.min(100, joy + STROKE_JOY);
      await sql`update pets set joy = ${next}, joy_at = ${at}::timestamptz, stroke_day = ${today}::date, strokes = ${used + 1} where user_id = ${userId}`;
      const { verified } = await facts(sql, userId);
      return { gained: Math.round(next - joy), gifts: await settle(sql, userId, row, next, row.fed_day === today, verified, now) };
    }
    if (body.action === "treat") {
      if (row.treat_day === today) throw new Error("Сегодняшнее угощение уже у вас");
      await sql`update pets set treat_day = ${today}::date where user_id = ${userId}`;
      await sql`insert into pet_food (user_id, food, count) values (${userId}, ${treatOf(userId, today)}, 1) on conflict (user_id, food) do update set count = least(pet_food.count + 1, ${MOST_IN_STOCK})`;
      return {};
    }
    if (body.action === "name") { await sql`update pets set name = ${petName(body.name)} where user_id = ${userId}`; return {}; }
    if (body.action === "remind") { await sql`update pets set remind = ${body.on === true} where user_id = ${userId}`; return {}; }
    throw new Error("Действие не найдено");
  });
  for (const gift of done.gifts ?? []) if (gift.badge) await import("@/lib/social/achievements").then((mod) => mod.grantAchievement(userId, gift.badge as "pet-week" | "pet-month"));
  return { ...(await petState(userId, now)), ...done };
}

/** Money and food change hands together or not at all. The number of the order makes a repeated request harmless. */
export async function purchaseFood(userId: string, id: string, count: number, price: number, idem: string): Promise<void> {
  const food = foodOf(id);
  if (!food) throw new Error("Такой еды нет");
  const total = foodCost(price, count), transfer = `food-${idem}`;
  await withTransaction(async (sql) => {
    const [purse] = await sql.query<{ balance: number }>("select balance from wallets where user_id = $1 for update", [userId]);
    if ((await sql`select 1 from wallet_transfers where id = ${transfer}`).length) return;
    if (!purse || Number(purse.balance) < total) throw new Error(`Нужно ${total} вублей`);
    const kept = await sql`
      insert into pet_food (user_id, food, count) values (${userId}, ${food.id}, ${count})
      on conflict (user_id, food) do update set count = pet_food.count + ${count} where pet_food.count + ${count} <= ${MOST_IN_STOCK} returning count`;
    if (!kept.length) throw new Error(`В запасе может быть не больше ${MOST_IN_STOCK} штук одного угощения`);
    await sql`update wallets set balance = balance - ${total} where user_id = ${userId}`;
    await sql`insert into wallet_transfers (id, from_id, to_id, amount, note) values (${transfer}, ${userId}, null, ${total}, ${`${food.title.ru}, ${count} шт.`})`;
  });
}

/** Once in the evening, only for those who asked: the streak is alive, but today nobody came. */
export async function remindPets(now = Date.now()): Promise<number> {
  const sql = await getSql(), today = careDay(now);
  const rows = await sql<{ user_id: string; name: string; streak: number }>`
    select user_id, name, streak from pets where remind and streak > 0 and care_day < ${today}::date and care_day >= ${today}::date - 1 - rests order by user_id limit 2000`;
  const { pushNotice } = await import("@/lib/social/push.server");
  for (const row of rows) {
    await pushNotice(row.user_id, "calendar", {
      id: `pet:${today}`, title: `${row.name || "Вион"} ждёт угощение`, body: `Серия заботы: ${row.streak}. Одного визита сегодня хватит, чтобы её продолжить.`, url: "/?place=shop&s=food",
    }, { kind: "pet", ref: today }).catch(() => undefined);
  }
  return rows.length;
}
