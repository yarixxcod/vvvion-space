import { getSql, type Sql } from "@/lib/db";
import { awayStep, type Away, type AwayMonths } from "./away-core";

const SEEN_EVERY = 6 * 3_600_000;
const told = new Map<string, number>();

/** The person is here. Cheap: a few writes a day for an account, and a failure changes nothing for the request. */
export function markSeen(userId: string) {
  const now = Date.now();
  if (now - (told.get(userId) ?? 0) < SEEN_EVERY) return;
  if (told.size > 20_000) told.clear();
  told.set(userId, now);
  void getSql().then((sql) => sql`
    insert into account_seen (user_id, seen_at) select id, now() from "user" where id = ${userId}
    on conflict (user_id) do update set seen_at = now()
  `).catch(() => { told.delete(userId); });
}

type Row = { user_id: string; months: AwayMonths; warned: "soon" | "last" | null; warned_at: string | null; email: string; due: string };
/** The term counts from the last visit or from the day it was chosen, whichever is later. */
const rowsOf = (sql: Sql, userId: string | null) => sql<Row>`
  select a.user_id, a.months::int as months, a.warned, a.warned_at::text as warned_at, u.email,
    to_char((greatest(a.chosen_at, s.seen_at, p.last_seen_at, (select max("createdAt") from "session" where "userId" = a.user_id)) + make_interval(months => a.months::int)) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as due
  from account_away a
  join "user" u on u.id = a.user_id
  left join account_seen s on s.user_id = a.user_id
  left join user_presence p on p.user_id = a.user_id
  where ${userId}::text is null or a.user_id = ${userId}
`;

export async function readAway(userId: string): Promise<Away> {
  const sql = await getSql();
  const { protectedMember } = await import("./member-erasure.server");
  if (await protectedMember(sql, userId)) return { months: 0, due: null, kept: true };
  const [row] = await rowsOf(sql, userId);
  return row ? { months: row.months, due: row.due } : { months: 0, due: null };
}

export async function saveAway(userId: string, months: AwayMonths): Promise<Away> {
  const sql = await getSql();
  if (!months) await sql`delete from account_away where user_id = ${userId}`;
  else {
    const { protectedMember } = await import("./member-erasure.server");
    if (await protectedMember(sql, userId)) throw new Error("Аккаунт администратора сам не удаляется");
    await sql`
      insert into account_away (user_id, months, chosen_at) values (${userId}, ${months}, now())
      on conflict (user_id) do update set months = excluded.months, chosen_at = now(), warned = null, warned_at = null
    `;
  }
  return readAway(userId);
}

const day = (iso: string) => new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(iso));
export const stillDue = async (sql: Sql, userId: string, now = Date.now()) => {
  const [row] = await rowsOf(sql, userId);
  return Boolean(row && awayStep(Date.parse(row.due), now, row.warned, Date.parse(row.warned_at ?? "")) === "erase");
};

/** Once a day. One account that fails does not stop the others. */
export async function runAway(now = Date.now()) {
  const sql = await getSql();
  const { sendMail } = await import("@/lib/mail/smtp.server");
  const { noteHtml } = await import("@/lib/mail/template.server");
  let failed = 0;
  const letter = (to: string, title: string, text: string) => sendMail({ to, subject: `VVVION — ${title}`, text: `${title}\n\n${text}\n\nhttps://vvvion.space`, html: noteHtml(title, text) });
  for (const row of await rowsOf(sql, null)) {
    try {
      const step = awayStep(Date.parse(row.due), now, row.warned, Date.parse(row.warned_at ?? ""));
      if (step === "wait") continue;
      if (step === "reset") { await sql`update account_away set warned = null, warned_at = null where user_id = ${row.user_id}`; continue; }
      if (step === "erase") {
        const { eraseAway } = await import("./member-erasure.server");
        if (await eraseAway(row.user_id, (open) => stillDue(open, row.user_id, now))) await letter(row.email, "Аккаунт удалён", "Вы давно не заходили в VVVion, и аккаунт удалён, как вы выбрали в настройках профиля.").catch(() => undefined);
        continue;
      }
      // At least a week is left after the last letter, even when the day itself has already passed.
      const at = day(new Date(Math.max(Date.parse(row.due), now + (step === "last" ? 7 : 8) * 86_400_000)).toISOString());
      const title = "Аккаунт скоро удалится";
      const text = `Вы давно не заходили в VVVion. В настройках профиля выбрано удаление при долгом отсутствии, поэтому ${at} аккаунт удалится вместе с чатами, файлами и перепиской. Чтобы он остался, просто зайдите на сайт или в приложение.`;
      // A letter that did not leave is not a warning: it is tried again tomorrow.
      await letter(row.email, title, text);
      await sql`update account_away set warned = ${step}, warned_at = ${new Date(now).toISOString()}::timestamptz where user_id = ${row.user_id}`;
      const { pushNotice } = await import("./push.server");
      await pushNotice(row.user_id, "security", { id: `away-${step}-${row.due.slice(0, 10)}`, title, body: text, url: "/?place=profile" }, { kind: `away-${step}`, ref: row.due.slice(0, 10) }).catch(() => undefined);
    } catch (error) { failed += 1; console.error("[away]", error instanceof Error ? error.name : "error"); }
  }
  if (failed) throw new Error("Some accounts were not handled");
}
