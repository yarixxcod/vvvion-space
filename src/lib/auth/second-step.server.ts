import { createHash, createHmac, randomBytes, randomInt } from "node:crypto";
import { getSql } from "@/lib/db";
import { env } from "@/lib/env.server";
import { assertPassword, sendSecondCode, takeSecondCode } from "@/lib/mail/codes.server";
import { openBotToken, sealBotToken } from "@/lib/social/telegram-secret.server";
import { newSecret, otpAddress, slotOfCode } from "./totp";

/** The second step of signing in: what a person has turned on, and the check of every kind of a code. */
export type SecondView = { on: boolean; app: boolean; mail: boolean; spare: number; password: boolean; verified: boolean; email: string; trusted: number };
export type SecondWay = "app" | "mail" | "spare";
type Row = { user_id: string; totp: string; totp_next: string; by_app: boolean; by_mail: boolean; spare: string[]; last_slot: string };

const digest = (text: string) => createHash("sha256").update(text).digest("hex");
const spareHash = (userId: string, code: string) => createHmac("sha256", env("BETTER_AUTH_SECRET") || "vvvion").update(`spare:${userId}:${code}`).digest("hex");
const plainSpare = (code: string) => code.toLowerCase().replace(/[^a-z0-9]/g, "");

async function rowOf(userId: string): Promise<Row | null> {
  const sql = await getSql();
  return (await sql<Row>`select user_id, totp, totp_next, by_app, by_mail, spare, last_slot::text as last_slot from second_step where user_id = ${userId}`)[0] ?? null;
}
export async function readSecond(userId: string): Promise<SecondView> {
  const sql = await getSql();
  const [row, [user], [trust]] = await Promise.all([rowOf(userId),
    sql<{ email: string; verified: boolean; password: boolean }>`select email, "emailVerified" as verified, exists(select 1 from account a where a."userId" = u.id and a."providerId" = 'credential' and a.password is not null) as password from "user" u where id = ${userId}`,
    sql<{ n: number }>`select count(*)::int as n from second_trust where user_id = ${userId} and expires_at > now()`]);
  return { on: Boolean(row && (row.by_app || row.by_mail)), app: row?.by_app ?? false, mail: row?.by_mail ?? false, spare: row?.spare.length ?? 0, password: user?.password ?? false, verified: user?.verified ?? false, email: user?.email ?? "", trusted: trust?.n ?? 0 };
}

const LETTERS = "abcdefghjkmnpqrstuvwxyz23456789";
async function makeSpare(userId: string): Promise<string[]> {
  const codes = Array.from({ length: 10 }, () => { const code = Array.from({ length: 10 }, () => LETTERS[randomInt(LETTERS.length)]).join(""); return `${code.slice(0, 5)}-${code.slice(5)}`; });
  const sql = await getSql();
  await sql`update second_step set spare = ${codes.map((code) => spareHash(userId, plainSpare(code)))}::text[], updated_at = now() where user_id = ${userId}`;
  return codes;
}

/** Ten wrong codes of any kind in a quarter of an hour, and the account rests. The count lives in the database, so a restart does not clear it. */
async function pace(userId: string) {
  const { checkChatRate } = await import("@/lib/ai/chat-rate.server");
  const rate = await checkChatRate(`second-step:${userId}`, 10);
  if (rate !== 200) throw new Error(rate === 429 ? "Слишком много попыток. Подождите 10 минут" : "Сервер занят. Попробуйте через минуту");
}
async function takeApp(row: Row, code: string): Promise<boolean> {
  if (!row.by_app || !row.totp) return false;
  const slot = slotOfCode(openBotToken(row.totp), code, Date.now());
  if (slot === null) return false;
  const sql = await getSql();
  return (await sql`update second_step set last_slot = ${slot} where user_id = ${row.user_id} and last_slot < ${slot} returning user_id`).length > 0;
}
async function takeSpare(row: Row, code: string): Promise<boolean> {
  const plain = plainSpare(code);
  if (plain.length !== 10) return false;
  const hash = spareHash(row.user_id, plain), sql = await getSql();
  return (await sql`update second_step set spare = array_remove(spare, ${hash}), updated_at = now() where user_id = ${row.user_id} and ${hash} = any(spare) returning user_id`).length > 0;
}
async function proven(userId: string, way: SecondWay, raw: string): Promise<void> {
  await pace(userId);
  const row = await rowOf(userId), code = raw.trim();
  if (!row) throw new Error("Двухэтапная защита не включена");
  if (way === "mail") { if (!row.by_mail) throw new Error("Код по почте не включён"); await takeSecondCode(userId, code); return; }
  if (!(way === "app" ? await takeApp(row, code.replace(/\s/g, "")) : await takeSpare(row, code))) throw new Error(way === "app" ? "Код не подошёл. Проверьте время на телефоне и введите новый" : "Резервный код не подошёл или уже использован");
}

// ---------- the settings ----------

export async function startApp(userId: string, password: string): Promise<{ secret: string; address: string }> {
  await pace(userId);
  await assertPassword(userId, password);
  const secret = newSecret(), sql = await getSql(), view = await readSecond(userId);
  await sql`insert into second_step (user_id, totp_next) values (${userId}, ${sealBotToken(secret)}) on conflict (user_id) do update set totp_next = excluded.totp_next, updated_at = now()`;
  return { secret, address: otpAddress(secret, view.email) };
}
export async function confirmApp(userId: string, code: string): Promise<{ codes: string[] | null }> {
  await pace(userId);
  const row = await rowOf(userId);
  if (!row?.totp_next) throw new Error("Начните настройку заново");
  const slot = slotOfCode(openBotToken(row.totp_next), code.replace(/\s/g, ""), Date.now());
  if (slot === null) throw new Error("Код не подошёл. Проверьте время на телефоне и введите новый");
  const sql = await getSql(), first = !row.by_app && !row.by_mail;
  await sql`update second_step set totp = totp_next, totp_next = '', by_app = true, last_slot = ${slot}, updated_at = now() where user_id = ${userId} and totp_next = ${row.totp_next}`;
  await told(userId, "Включён вход с кодом из приложения");
  return { codes: first || !row.spare.length ? await makeSpare(userId) : null };
}
export async function startMail(userId: string, password: string): Promise<void> {
  await pace(userId);
  await assertPassword(userId, password);
  if (!(await readSecond(userId)).verified) throw new Error("Сначала подтвердите почту");
  await sendSecondCode(userId);
}
export async function confirmMail(userId: string, code: string): Promise<{ codes: string[] | null }> {
  await pace(userId);
  await takeSecondCode(userId, code);
  const sql = await getSql(), row = await rowOf(userId), first = !row || (!row.by_app && !row.by_mail);
  await sql`insert into second_step (user_id, by_mail) values (${userId}, true) on conflict (user_id) do update set by_mail = true, updated_at = now()`;
  await told(userId, "Включён вход с кодом из письма");
  return { codes: first || !row?.spare.length ? await makeSpare(userId) : null };
}
/** A way is turned off only by the password and a code of a way that still works. */
export async function turnOff(userId: string, input: { what: "app" | "mail" | "all"; password: string; way: SecondWay; code: string }): Promise<SecondView> {
  await assertPassword(userId, input.password);
  await proven(userId, input.way, input.code);
  const sql = await getSql();
  if (input.what === "app") await sql`update second_step set by_app = false, totp = '', totp_next = '', updated_at = now() where user_id = ${userId}`;
  if (input.what === "mail") await sql`update second_step set by_mail = false, updated_at = now() where user_id = ${userId}`;
  await sql`delete from second_step where user_id = ${userId} and (${input.what} = 'all' or (not by_app and not by_mail))`;
  await sql`delete from second_trust where user_id = ${userId}`;
  await told(userId, input.what === "all" ? "Двухэтапная защита выключена" : "Способы второго шага изменены");
  return readSecond(userId);
}
export async function newSpare(userId: string, password: string): Promise<{ codes: string[] }> {
  await pace(userId);
  await assertPassword(userId, password);
  if (!(await readSecond(userId)).on) throw new Error("Сначала включите двухэтапную защиту");
  return { codes: await makeSpare(userId) };
}
/** A code by mail for a person who is signed in and is about to change the settings. */
export async function sendOwn(userId: string): Promise<void> {
  if (!(await readSecond(userId)).mail) throw new Error("Код по почте не включён");
  await sendSecondCode(userId);
}
export async function forgetDevices(userId: string): Promise<void> { const sql = await getSql(); await sql`delete from second_trust where user_id = ${userId}`; }
async function told(userId: string, title: string) {
  await import("@/lib/social/push.server").then((mod) => mod.pushNotice(userId, "security", { id: `second:${Date.now()}`, title, body: "Если это были не вы, сразу смените пароль и напишите в поддержку.", url: "/" })).catch(() => undefined);
}

// ---------- signing in ----------

/** Which ways this person has now; null: the first step is enough. */
export async function secondWays(userId: string, first: "password" | "mail"): Promise<SecondWay[] | null> {
  const row = await rowOf(userId);
  if (!row || (!row.by_app && !row.by_mail)) return null;
  const ways: SecondWay[] = [];
  if (row.by_app) ways.push("app");
  if (row.by_mail && first !== "mail") ways.push("mail");
  if (row.spare.length) ways.push("spare");
  return ways;
}
export async function openTicket(userId: string, first: "password" | "mail"): Promise<string> {
  const ticket = randomBytes(32).toString("base64url"), sql = await getSql();
  await sql`delete from second_tickets where expires_at <= now()`;
  await sql`insert into second_tickets (hash, user_id, first, expires_at) values (${digest(ticket)}, ${userId}, ${first}, now() + interval '10 minutes')`;
  return ticket;
}
async function ticketOf(ticket: string): Promise<{ user_id: string; first: "password" | "mail" }> {
  const sql = await getSql();
  const [row] = await sql<{ user_id: string; first: "password" | "mail" }>`select user_id, first from second_tickets where hash = ${digest(ticket)} and expires_at > now() and attempts < 6`;
  if (!row) throw new Error("Время вышло. Войдите ещё раз");
  return row;
}
export async function mailTicket(ticket: string): Promise<void> {
  const { user_id, first } = await ticketOf(ticket);
  if (!(await secondWays(user_id, first))?.includes("mail")) throw new Error("Код по почте не включён");
  await sendSecondCode(user_id);
}
/** The person behind a ticket, once the code is right. A ticket opens the door once. */
export async function passTicket(ticket: string, way: SecondWay, code: string): Promise<string> {
  const { user_id, first } = await ticketOf(ticket), sql = await getSql(), hash = digest(ticket);
  if (!(await secondWays(user_id, first))?.includes(way)) throw new Error("Этот способ не включён");
  const counted = await sql`update second_tickets set attempts = attempts + 1 where hash = ${hash} and attempts < 6 returning hash`;
  if (!counted.length) throw new Error("Слишком много попыток. Войдите ещё раз");
  await proven(user_id, way, code);
  if (!(await sql`delete from second_tickets where hash = ${hash} returning hash`).length) throw new Error("Время вышло. Войдите ещё раз");
  return user_id;
}
export const TRUST_DAYS = 30;
export async function trustDevice(userId: string): Promise<string> {
  const token = randomBytes(32).toString("base64url"), sql = await getSql();
  await sql`delete from second_trust where expires_at <= now()`;
  await sql`insert into second_trust (hash, user_id, expires_at) values (${digest(token)}, ${userId}, now() + ${TRUST_DAYS}::int * interval '1 day')`;
  return token;
}
export async function deviceTrusted(userId: string, token: string): Promise<boolean> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return false;
  const sql = await getSql();
  return (await sql`select 1 as one from second_trust where hash = ${digest(token)} and user_id = ${userId} and expires_at > now()`).length > 0;
}
