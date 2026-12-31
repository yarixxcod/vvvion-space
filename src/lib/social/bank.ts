import { peopleQuery, peopleLike } from "@/lib/social/people-query";
import { createServerFn } from "@tanstack/react-start";
import { setResponseStatus } from "@tanstack/react-start/server";
import { wholeVubles } from "@/lib/social/amount";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql, withTransaction } from "@/lib/db";
import { assertActive } from "@/lib/social/access";

const START = 1000;
/** For the one who invited, and only for a few people a day: made-up accounts are not worth the trouble. */
export const REFERRAL = 300;
const REFERRALS_PER_DAY = 3;

export type BankMove = {
  id: string;
  direction: "in" | "out";
  name: string;
  amount: number;
  note: string;
  createdAt: string;
};

export type BankPerson = {
  handle?: string | null;
  id: string;
  name: string;
  image: string | null;
};

export type BankCard = {
  holder: string;
  /** The eight digits by which others find this wallet. */
  pan: string;
};

export type BankInvite = {
  id: string;
  name: string;
  image: string | null;
  createdAt: string;
};

export type BankLoan = {
  principal: number;
  left: number;
  dueAt: number;
};

export type BankSnapshot = {
  balance: number;
  nextGrantAt: number;
  boostRequests: number;
  boostTokens: number;
  boostUntil: number | null;
  card: BankCard;
  history: BankMove[];
  referralCode: string;
  invited: BankInvite[];
  loan: BankLoan | null;
  /** What can go to other people: borrowed Vubli stay with the one who took them. */
  free: number;
};

export type ClaimStatus = "rewarded" | "limit" | "already" | "self" | "stale" | "unknown" | "empty";

function personId(value: unknown): string {
  if (typeof value !== "string") throw new Error("Выберите, кому перевести");
  const id = value.trim();
  if (!id || id.length > 128 || /[\s"'<>]/.test(id)) throw new Error("Выберите, кому перевести");
  return id;
}

const refusals = new WeakSet<Error>();
function rejectAmount(message: string): never {
  const refusal = new Error(message);
  refusals.add(refusal);
  throw refusal;
}
/** For the page: a refusal is the mistake of the request and not of the server. The app sets its own status. */
const asked = <T>(work: Promise<T>) => work.catch((error: unknown) => {
  if (error instanceof Error && refusals.has(error)) try { setResponseStatus(400); } catch { /* the message still rejects the request */ }
  throw error;
});

function amountOf(value: unknown): number {
  const n = wholeVubles(value);
  if (n == null) rejectAmount("Сумма от 1 до 100 000 вублей");
  return n;
}

/** Notes stay in the history as they were written; the words shown are of today. */
const SHOWN: Record<string, string> = { "Кредит": "Взято в долг", "Возврат кредита": "Возврат долга", "Кредит в минус": "Долг списан" };

function noteOf(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, 80);
}

function queryOf(value: unknown): string {
  if (typeof value !== "string") return "";
  return peopleQuery(value);
}

function randInt(max: number): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0] % max;
}

function luhnCheck(body: string): string {
  let sum = 0;
  const digits = body.split("").reverse();
  for (let i = 0; i < digits.length; i += 1) {
    let n = Number(digits[i]);
    if (i % 2 === 0) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
  }
  return String((10 - (sum % 10)) % 10);
}

function makePan(): string {
  let body = "7770";
  for (let i = 0; i < 11; i += 1) body += randInt(10).toString();
  return body + luhnCheck(body);
}

function makeExp(): string {
  const month = String(1 + randInt(12)).padStart(2, "0");
  const year = String((new Date().getFullYear() + 3 + randInt(4)) % 100).padStart(2, "0");
  return `${month}/${year}`;
}

function makeCvv(): string {
  return String(randInt(1000)).padStart(3, "0");
}

function makeCode(): string {
  const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let out = "";
  for (const byte of bytes) out += alphabet[byte % alphabet.length];
  return out;
}

async function ensureReferralCode(userId: string): Promise<string> {
  const sql = await getSql();
  const existing = await sql<{ code: string }>`select code from referral_codes where user_id = ${userId}`;
  if (existing[0]?.code) return existing[0].code;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = makeCode();
    try {
      const rows = await sql<{ code: string }>`
        insert into referral_codes (user_id, code)
        values (${userId}, ${code})
        on conflict (user_id) do nothing
        returning code
      `;
      if (rows[0]?.code) return rows[0].code;
    } catch {
      /* code clash, try another */
    }
    const again = await sql<{ code: string }>`select code from referral_codes where user_id = ${userId}`;
    if (again[0]?.code) return again[0].code;
  }
  throw new Error("Не удалось сделать ссылку");
}

function referralCodeOf(value: unknown): string {
  const raw = typeof value === "string" ? value : value && typeof value === "object" ? (value as { code?: unknown }).code : "";
  if (typeof raw !== "string") return "";
  const code = raw.trim().toLowerCase();
  return /^[a-z0-9]{8}$/.test(code) ? code : "";
}

async function ensureCard(userId: string) {
  const sql = await getSql();
  const rows = await sql<{ card_pan: string | null }>`
    select card_pan from wallets where user_id = ${userId}
  `;
  if (rows[0]?.card_pan && /^\d{16}$/.test(rows[0].card_pan)) return;
  const pan = makePan();
  const exp = makeExp();
  const cvv = makeCvv();
  await sql`
    update wallets
    set card_pan = ${pan}, card_exp = ${exp}, card_cvv = ${cvv}
    where user_id = ${userId}
      and (card_pan is null or length(card_pan) <> 16)
  `;
}

export async function ensureWallet(userId: string) {
  const sql = await getSql();
  await sql`
    insert into wallets (user_id, balance, last_grant_at)
    values (${userId}, ${START}, now())
    on conflict (user_id) do nothing
  `;
  await ensureCard(userId);
}

async function bankMoves(userId: string, days: 5 | 30): Promise<BankMove[]> {
  const sql = await getSql();
  const rows = await sql<{
    id: string;
    amount: number;
    note: string;
    created_at: string;
    from_id: string | null;
    to_id: string | null;
    from_name: string | null;
    to_name: string | null;
  }>`
    select t.id,
           t.amount,
           t.note,
           t.created_at::text as created_at,
           t.from_id,
           t.to_id,
           fu.name as from_name,
           tu.name as to_name
    from wallet_transfers t
    left join "user" fu on fu.id = t.from_id
    left join "user" tu on tu.id = t.to_id
    where (t.from_id = ${userId} or t.to_id = ${userId})
      and t.created_at >= now() - (${days === 30 ? "30 days" : "5 days"}::interval)
    order by t.created_at desc
    limit 40
  `;
  return rows.map((move) => {
    const incoming = move.to_id === userId && move.from_id !== userId;
    return {
      id: move.id,
      direction: incoming ? "in" : "out",
      name: incoming ? move.from_name || "Участник" : move.to_name || "Участник",
      amount: Number(move.amount),
      note: SHOWN[move.note] ?? move.note,
      createdAt: move.created_at,
    };
  });
}

/** Read-only snapshot for installed clients: no cards, account creation or loan collections. */
export async function readMobileBankActivity(userId: string) {
  const sql = await getSql();
  const [history, wallets, referrals] = await Promise.all([
    bankMoves(userId, 30),
    sql<{ balance: number }>`select balance from wallets where user_id = ${userId}`,
    sql<{ code: string | null; invites: string | number }>`
      select (select code from referral_codes where user_id = ${userId}) as code,
             (select coalesce(sum(paid), 0) from referral_joins where inviter_id = ${userId}) as invites
    `,
  ]);
  return { history, balance: Number(wallets[0]?.balance ?? 0),
    invite: { code: referrals[0]?.code ?? null, earned: Number(referrals[0]?.invites ?? 0) } };
}

async function readBank(userId: string, days: 5 | 30 = 5): Promise<BankSnapshot> {
  await ensureWallet(userId);
  await collectDueLoan(userId);
  const sql = await getSql();
  const wallet = await sql<{
    balance: number;
    grant_ms: number | string;
    card_pan: string | null;
    holder: string | null;
  }>`
    select w.balance,
           (extract(epoch from w.last_grant_at) * 1000) as grant_ms,
           w.card_pan,
           u.name as holder
    from wallets w
    left join "user" u on u.id = w.user_id
    where w.user_id = ${userId}
  `;
  const boost = await sql<{ extra: number; extra_tokens: number; until_ms: number | string | null }>`
    select coalesce(sum(extra_requests), 0) as extra,
           coalesce(sum(extra_tokens), 0) as extra_tokens,
           max(extract(epoch from expires_at) * 1000) as until_ms
    from limit_boosts
    where user_id = ${userId}
      and expires_at > now()
  `;
  const moves = await bankMoves(userId, days);
  const invitedRows = await sql<{ id: string; name: string | null; image: string | null; created_at: string }>`
    select j.invitee_id as id, u.name, u.image, j.created_at::text as created_at
    from referral_joins j
    join "user" u on u.id = j.invitee_id
    where j.inviter_id = ${userId}
    order by j.created_at desc
    limit 40
  `;
  const referralCode = await ensureReferralCode(userId);
  const loanRows = await sql<{ principal: number; left_amount: number; due_ms: number | string }>`
    select principal,
           left_amount,
           (extract(epoch from due_at) * 1000) as due_ms
    from bank_loans
    where user_id = ${userId} and closed_at is null
    order by created_at desc
    limit 1
  `;
  const row = wallet[0];
  const grantMs = Math.round(Number(row?.grant_ms ?? Date.now()));
  const until = boost[0]?.until_ms == null ? null : Math.round(Number(boost[0].until_ms));
  const debt = Number(loanRows[0]?.left_amount ?? 0);
  const pan = row?.card_pan && /^\d{16}$/.test(row.card_pan) ? row.card_pan : "7770000000000000";
  return {
    balance: Number(row?.balance ?? 0),
    nextGrantAt: grantMs + 24 * 60 * 60 * 1000,
    boostRequests: Number(boost[0]?.extra ?? 0),
    boostTokens: Number(boost[0]?.extra_tokens ?? 0),
    boostUntil: until && Number.isFinite(until) ? until : null,
    card: {
      holder: (row?.holder || "Участник").slice(0, 42),
      pan: pan.slice(-8),
    },
    history: moves,
    referralCode,
    invited: invitedRows.map((person) => ({
      id: person.id,
      name: person.name || "Участник",
      image: person.image,
      createdAt: person.created_at,
    })),
    loan: loanRows[0]
      ? {
          principal: Number(loanRows[0].principal),
          left: Number(loanRows[0].left_amount),
          dueAt: Math.round(Number(loanRows[0].due_ms)),
        }
      : null,
    free: Math.max(0, Number(row?.balance ?? 0) - debt),
  };
}

/** The whole wallet for the app: the same numbers as on the page. */
export async function walletFor(userId: string): Promise<BankSnapshot> { return readBank(userId, 30); }
export const sendInput = (raw: { toId?: unknown; amount?: unknown; note?: unknown }) => ({ toId: personId(raw.toId), amount: amountOf(raw.amount), note: noteOf(raw.note) });
export const loanInput = loanAmount;
export const sumInput = amountOf;

export const getBank = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((input: unknown): 5 | 30 => {
    const raw = typeof input === "number" ? input : input && typeof input === "object" ? (input as { days?: unknown }).days : undefined;
    return raw === 30 ? 30 : 5;
  })
  .handler(async ({ context, data }): Promise<BankSnapshot> => {
    await assertActive(context.userId);
    return readBank(context.userId, data);
  });

export const searchBankPeople = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => queryOf(input && typeof input === "object" ? (input as { query?: unknown }).query : ""))
  .handler(({ context, data }) => bankPeople(context.userId, data));
export async function bankPeople(userId: string, data: string): Promise<BankPerson[]> {
  await assertActive(userId);
  if (data.length < 2) return [];
  const sql = await getSql();
  const like = peopleLike(data);
  return await sql<BankPerson>`
    select u.id, coalesce(u.name, 'Участник') as name, u.image, h.handle
    from "user" u
    left join user_handles h on h.user_id = u.id
    where u.id <> ${userId}
      and (u.name ilike ${like} or h.handle ilike ${like})
      and not exists (select 1 from members m where m.user_id = u.id and m.banned_at is not null)
    order by (h.handle = ${data.toLowerCase()}) desc nulls last, u.name asc, u.id
    limit 8
  `;
}

export const findCardOwner = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const raw = typeof input === "string" ? input : input && typeof input === "object" ? (input as { pan?: unknown }).pan : "";
    const pan = String(raw ?? "").replace(/\D/g, "");
    // Old sixteen-digit numbers that people wrote down keep working.
    if (!/^(?:\d{8}|\d{16})$/.test(pan)) throw new Error("Номер кошелька — 8 цифр");
    return pan;
  })
  .handler(({ context, data }) => walletOwner(context.userId, data));
export async function walletOwner(userId: string, data: string): Promise<BankPerson> {
  await assertActive(userId);
  const sql = await getSql();
  const rows = await sql<{ id: string; name: string | null; image: string | null }>`
    select u.id, u.name, u.image
    from wallets w
    join "user" u on u.id = w.user_id
    where w.card_pan = ${data} or (length(${data}) = 8 and right(w.card_pan, 8) = ${data})
    limit 2
  `;
  const row = rows[0];
  if (!row) throw new Error("Кошелёк не найден");
  if (rows.length > 1) throw new Error("Номер совпал у двоих. Найдите человека по имени");
  if (row.id === userId) throw new Error("Это ваш кошелёк");
  return { id: row.id, name: row.name || "Участник", image: row.image };
}

export const DEBT_STAYS = "Вубли, взятые в долг, можно потратить только на себя в Магазине";

/** The balance and the part of it that may go to someone else. Locks the wallet until the end of the transaction. */
export async function freeToSend(sql: Awaited<ReturnType<typeof getSql>>, userId: string): Promise<{ balance: number; free: number }> {
  const [wallet] = await sql<{ balance: number }>`select balance from wallets where user_id = ${userId} for update`;
  const [debt] = await sql<{ left: number }>`select coalesce(sum(left_amount), 0)::int as left from bank_loans where user_id = ${userId} and closed_at is null`;
  const balance = Number(wallet?.balance ?? 0);
  return { balance, free: balance - Number(debt?.left ?? 0) };
}

export const transferWoobli = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!input || typeof input !== "object") throw new Error("Перевод не собран");
    const raw = input as { toId?: unknown; amount?: unknown; note?: unknown };
    return { toId: personId(raw.toId), amount: amountOf(raw.amount), note: noteOf(raw.note) };
  })
  .handler(({ context, data }) => asked(sendVubli(context.userId, data)));
export async function sendVubli(userId: string, data: { toId: string; amount: number; note: string }, id: string = crypto.randomUUID()): Promise<BankSnapshot> {
  await assertActive(userId);
  if (data.toId === userId) throw new Error("Себе перевести нельзя");
  const sql = await getSql();
  const known = await sql<{ id: string }>`select id from "user" where id = ${data.toId}`;
  if (!known.length) throw new Error("Такого участника нет");
  await ensureWallet(userId);
  await ensureWallet(data.toId);
  const done = await withTransaction(async (sql) => {
  // The row is taken first, so a debt opened at the same moment is seen too.
  const free = await freeToSend(sql, userId);
  if (free.balance >= data.amount && free.free < data.amount) rejectAmount(DEBT_STAYS);
  return sql<{ id: string }>`
    with debit as (
      update wallets
      set balance = balance - ${data.amount}
      where user_id = ${userId} and balance >= ${data.amount}
      returning user_id
    ),
    credit as (
      update wallets
      set balance = balance + ${data.amount}
      where user_id = ${data.toId} and exists (select 1 from debit)
      returning user_id
    )
    insert into wallet_transfers (id, from_id, to_id, amount, note)
    select ${id}, ${userId}, ${data.toId}, ${data.amount}, ${data.note}
    where exists (select 1 from credit)
    returning id
  `;
  });
  if (!done.length) rejectAmount("Не хватает вублей");
  const from = userId;
  void import("@/lib/social/push.server")
    .then(async (mod) => {
      const { senderName } = await import("@/lib/social/telegram.server");
      const name = await senderName(from);
      await mod.pushNotice(data.toId, "money", {
        id: `vubli-in:${id}`,
        title: `Вам перевели ${data.amount} вублей`,
        body: `От ${name}`,
        url: "/c/bank",
      });
    })
    .catch(() => undefined);
  return readBank(userId);
}

export const claimReferral = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(referralCodeOf)
  .handler(async ({ context, data }): Promise<{ status: ClaimStatus }> => {
    if (!data) return { status: "empty" };
    await assertActive(context.userId);
    return claimFriend(context.userId, data);
  });

/** A new account names who has invited it. */
export async function claimFriend(userId: string, data: string): Promise<{ status: ClaimStatus }> {
    const sql = await getSql();
    const inviter = await sql<{ user_id: string }>`select user_id from referral_codes where code = ${data}`;
    if (!inviter.length) return { status: "unknown" };
    const inviterId = inviter[0].user_id;
    if (inviterId === userId) return { status: "self" };
    const joined = await sql<{ invitee_id: string }>`
      select invitee_id from referral_joins where invitee_id = ${userId}
    `;
    if (joined.length) return { status: "already" };
    const fresh = await sql<{ created_at: string }>`
      select "createdAt"::text as created_at
      from "user"
      where id = ${userId}
    `;
    const created = fresh[0] ? Date.parse(fresh[0].created_at) : Number.NaN;
    if (!Number.isFinite(created) || Date.now() - created > 48 * 60 * 60 * 1000) return { status: "stale" };
    await ensureWallet(inviterId);
    return withTransaction(async (sql): Promise<{ status: ClaimStatus }> => {
    // One at a time for the same inviter, so the daily number is counted right.
    await sql`select user_id from wallets where user_id = ${inviterId} for update`;
    const [today] = await sql<{ n: number }>`select count(*)::int as n from referral_joins where inviter_id = ${inviterId} and created_at > now() - interval '24 hours'`;
    const pay = Number(today?.n ?? 0) < REFERRALS_PER_DAY ? REFERRAL : 0;
    const paid = await sql<{ user_id: string }>`
      with joined as (
        insert into referral_joins (invitee_id, inviter_id, paid)
        values (${userId}, ${inviterId}, ${pay})
        on conflict (invitee_id) do nothing
        returning invitee_id
      )
      update wallets
      set balance = balance + ${pay}
      where user_id = ${inviterId}
        and exists (select 1 from joined)
      returning user_id
    `;
    if (!paid.length) return { status: "already" };
    return { status: pay ? "rewarded" : "limit" };
    });
}

const LOAN_AMOUNTS = new Set([500, 1000, 2000]);

function loanAmount(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!LOAN_AMOUNTS.has(n)) throw new Error("В долг: 500, 1000 или 2000 вублей");
  return n;
}

async function collectDueLoan(userId: string): Promise<void> {
  const sql = await getSql();
  const open = await sql<{ id: string; left_amount: number }>`
    select id, left_amount
    from bank_loans
    where user_id = ${userId} and closed_at is null and due_at <= now()
    limit 1
  `;
  const loan = open[0];
  if (!loan) return;
  const left = Number(loan.left_amount);
  if (left <= 0) {
    await sql`update bank_loans set closed_at = now(), left_amount = 0 where id = ${loan.id}`;
    return;
  }
  const id = `loan-due-${loan.id}`;
  await sql`
    with done as (
      update bank_loans
      set left_amount = 0, closed_at = now()
      where id = ${loan.id} and closed_at is null
      returning id
    ),
    cut as (
      update wallets
      set balance = balance - ${left}
      where user_id = ${userId} and exists (select 1 from done)
      returning user_id
    )
    insert into wallet_transfers (id, from_id, to_id, amount, note)
    select ${id}, ${userId}, null, ${left}, 'Кредит в минус'
    where exists (select 1 from cut)
  `;
}

export const takeLoan = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => loanAmount(input && typeof input === "object" ? (input as { amount?: unknown }).amount : input))
  .handler(({ context, data }) => asked(borrowVubli(context.userId, data)));
export async function borrowVubli(userId: string, data: number): Promise<BankSnapshot> {
  await assertActive(userId);
  await ensureWallet(userId);
  await collectDueLoan(userId);
  const loanId = crypto.randomUUID();
  const moveId = `loan-${loanId}`;
  await withTransaction(async (sql) => {
  // The purse is held first: two taps at once used to open two debts.
  await sql`select user_id from wallets where user_id = ${userId} for update`;
  const open = await sql<{ id: string }>`
    select id from bank_loans where user_id = ${userId} and closed_at is null limit 1
  `;
  if (open.length) throw new Error("Сначала верните прошлый долг");
  const purse = await sql<{ balance: number }>`select balance from wallets where user_id = ${userId}`;
  if (Number(purse[0]?.balance ?? 0) < 0) throw new Error("Пока баланс ниже нуля, взять в долг нельзя");
  const done = await sql<{ id: string }>`
    with credit as (
      update wallets
      set balance = balance + ${data}
      where user_id = ${userId}
      returning user_id
    ),
    loan as (
      insert into bank_loans (id, user_id, principal, left_amount, due_at)
      select ${loanId}, user_id, ${data}, ${data}, now() + interval '7 days'
      from credit
      returning id
    )
    insert into wallet_transfers (id, from_id, to_id, amount, note)
    select ${moveId}, null, ${userId}, ${data}, 'Кредит'
    where exists (select 1 from loan)
    returning id
  `;
  if (!done.length) throw new Error("Не получилось взять в долг");
  });
  return readBank(userId);
}

export const repayLoan = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const raw = input && typeof input === "object" ? (input as { amount?: unknown; full?: unknown }).amount : input;
    return amountOf(raw);
  })
  .handler(({ context, data }) => asked(repayVubli(context.userId, data)));
export async function repayVubli(userId: string, data: number): Promise<BankSnapshot> {
  await assertActive(userId);
  await ensureWallet(userId);
  await withTransaction(async (sql) => {
  // The same for a payment: the second of two taps used to take money for a debt that was closed already.
  await sql`select user_id from wallets where user_id = ${userId} for update`;
  const open = await sql<{ id: string; left_amount: number }>`
    select id, left_amount from bank_loans
    where user_id = ${userId} and closed_at is null
    limit 1
  `;
  const loan = open[0];
  if (!loan) throw new Error("Долга нет");
  const left = Number(loan.left_amount);
  if (data > left) rejectAmount("Сумма больше остатка");
  const pay = data;
  const moveId = `repay-${crypto.randomUUID()}`;
  const done = await sql<{ id: string }>`
    with debit as (
      update wallets
      set balance = balance - ${pay}
      where user_id = ${userId} and balance >= ${pay}
      returning user_id
    ),
    loan as (
      update bank_loans
      set left_amount = left_amount - ${pay},
          closed_at = case when left_amount - ${pay} <= 0 then now() else null end
      where id = ${loan.id} and closed_at is null and left_amount >= ${pay}
        and exists (select 1 from debit)
      returning id
    )
    insert into wallet_transfers (id, from_id, to_id, amount, note)
    select ${moveId}, ${userId}, null, ${pay}, 'Возврат кредита'
    where exists (select 1 from loan)
    returning id
  `;
  if (!done.length) rejectAmount("Не хватает вублей для этого возврата");
  });
  return readBank(userId);
}

export const settleLoan = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(({ context }) => asked(settleVubli(context.userId)));
export async function settleVubli(userId: string): Promise<BankSnapshot> {
  await assertActive(userId);
  await ensureWallet(userId);
  const sql = await getSql();
  const open = await sql<{ id: string; left_amount: number }>`
    select id, left_amount from bank_loans
    where user_id = ${userId} and closed_at is null
    limit 1
  `;
  const loan = open[0];
  if (!loan) throw new Error("Долга нет");
  const left = Number(loan.left_amount);
  const moveId = `loan-minus-${loan.id}`;
  await sql`
    with done as (
      update bank_loans
      set left_amount = 0, closed_at = now()
      where id = ${loan.id} and closed_at is null
      returning id
    ),
    cut as (
      update wallets
      set balance = balance - ${left}
      where user_id = ${userId} and exists (select 1 from done)
      returning user_id
    )
    insert into wallet_transfers (id, from_id, to_id, amount, note)
    select ${moveId}, ${userId}, null, ${left}, 'Кредит в минус'
    where exists (select 1 from cut)
  `;
  return readBank(userId);
}

