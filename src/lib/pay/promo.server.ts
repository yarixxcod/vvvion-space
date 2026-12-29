import { getSql, withTransaction } from "@/lib/db";
import { friendCode, promoCode, promoGift, promoRefusal, REFUSED, type PromoKind } from "./promo-core.ts";

type CodeRow = {
  code: string; kind: PromoKind; amount: number; title: string; max_uses: number | null; min_rub: number; fresh_only: boolean;
  starts_ms: string | number; ends_ms: string | number | null; enabled: boolean; uses: number;
};
const COLUMNS = `c.code, c.kind, c.amount, c.title, c.max_uses, c.min_rub, c.fresh_only, floor(extract(epoch from c.starts_at) * 1000)::bigint as starts_ms,
  floor(extract(epoch from c.ends_at) * 1000)::bigint as ends_ms, c.enabled, (select count(*) from promo_uses u where u.code = c.code)::int as uses`;

export type WaitingPromo = { code: string; amount: number; minRub: number; title: string };

/** The per cent that waits for the next top-up of this sum. The biggest one wins. */
export async function waitingPromo(userId: string, rub?: number): Promise<WaitingPromo | null> {
  const sql = await getSql();
  const [row] = await sql.query<{ code: string; amount: number; min_rub: number; title: string }>(
    `select c.code, c.amount, c.min_rub, c.title from promo_uses u join promo_codes c on c.code = u.code
     where u.user_id = $1 and u.state = 'waiting' and c.kind = 'bonus' and c.enabled and (c.ends_at is null or c.ends_at > now()) and ($2::int is null or c.min_rub <= $2::int)
     order by c.amount desc, u.created_at limit 1`,
    [userId, rub ?? null],
  );
  return row ? { code: row.code, amount: Number(row.amount), minRub: Number(row.min_rub), title: row.title } : null;
}

export type Redeemed = { ok: true; kind: PromoKind | "friend"; text: string; balance: number };
const refuse = (message: string): never => { throw new Error(message); };

/** One field takes everything: a promo code of an action and the code of a friend. */
export async function redeemCode(userId: string, raw: unknown): Promise<Redeemed> {
  const { allowPush } = await import("@/lib/social/push.server");
  if (!allowPush(`promo:${userId}`, 12, 10 * 60_000)) refuse("Слишком много попыток. Подождите 10 минут");
  const { claimFriend, ensureWallet } = await import("@/lib/social/bank");
  await ensureWallet(userId);
  const code = promoCode(raw);
  const given = code ? await givePromo(userId, code) : null;
  if (given) return { ok: true, ...given, balance: await balanceOf(userId) };
  const friend = friendCode(raw);
  if (friend) {
    const { status } = await claimFriend(userId, friend);
    if (status === "rewarded" || status === "limit") return { ok: true, kind: "friend", text: "Код друга принят. Спасибо, что пришли по приглашению", balance: await balanceOf(userId) };
    if (status === "self") refuse("Это ваш собственный код. Отправьте его другу");
    if (status === "already") refuse("Код друга у вас уже указан");
    if (status === "stale") refuse("Код друга вводят в первые двое суток после создания аккаунта");
  }
  return refuse("Такого кода нет. Проверьте буквы и цифры");
}

async function balanceOf(userId: string) {
  const sql = await getSql();
  const [row] = await sql<{ balance: number }>`select balance::int as balance from wallets where user_id = ${userId}`;
  return Number(row?.balance ?? 0);
}

async function givePromo(userId: string, code: string): Promise<{ kind: PromoKind; text: string } | null> {
  return withTransaction(async (sql) => {
    // The row of the code is held till the end, so a limited code is never given more times than allowed.
    const [held] = await sql.query<{ code: string }>("select code from promo_codes where code = $1 for update", [code]);
    if (!held) return null;
    const [row] = await sql.query<CodeRow>(`select ${COLUMNS} from promo_codes c where c.code = $1`, [code]);
    const [person] = await sql.query<{ age: string | number }>(`select floor(extract(epoch from now() - "createdAt") * 1000)::bigint as age from "user" where id = $1`, [userId]);
    const [mine] = await sql.query<{ state: string }>("select state from promo_uses where code = $1 and user_id = $2", [code, userId]);
    if (mine) refuse(mine.state === "waiting" ? "Промокод уже включён. Он сработает на следующем пополнении" : "Вы уже использовали этот промокод");
    const no = promoRefusal({
      kind: row.kind, amount: Number(row.amount), enabled: row.enabled, startsAt: Number(row.starts_ms), endsAt: row.ends_ms === null ? null : Number(row.ends_ms),
      maxUses: row.max_uses === null ? null : Number(row.max_uses), uses: Number(row.uses), freshOnly: row.fresh_only,
    }, Date.now(), Number(person?.age ?? 0));
    if (no) refuse(REFUSED[no]);
    const amount = Number(row.amount), id = crypto.randomUUID(), waits = row.kind === "bonus";
    await sql.query(`insert into promo_uses (id, code, user_id, state, given, used_at) values ($1, $2, $3, $4, $5, case when $4 = 'used' then now() end)`, [id, code, userId, waits ? "waiting" : "used", waits ? 0 : amount]);
    if (row.kind === "vubli") {
      const [purse] = await sql.query<{ balance: number }>("update wallets set balance = balance + $2 where user_id = $1 returning balance", [userId, amount]);
      if (!purse) refuse("Кошелёк недоступен");
      await sql.query("insert into wallet_transfers (id, from_id, to_id, amount, note) values ($1, null, $2, $3, $4)", [`promo-${id}`, userId, amount, `Промокод ${code}`]);
      await sql.query(
        `insert into wallet_ledger (id, user_id, kind, bucket, amount, balance_after, idem_key, ref_type, ref_id) values ($1, $2, 'adjust', 'balance', $3, $4, $5, 'promo', $6)`,
        [crypto.randomUUID(), userId, amount, purse.balance, `promo:${code}`, code],
      );
    }
    if (row.kind === "premium") await sql.query(
      `insert into premium_grants (user_id, until_at, source, granted_by, updated_at) values ($1, now() + $2 * interval '1 day', 'promo', null, now())
       on conflict (user_id) do update set until_at = greatest(premium_grants.until_at, now()) + $2 * interval '1 day', updated_at = now()`,
      [userId, amount],
    );
    if (row.kind === "connect") { const { giftConnectDays } = await import("@/lib/social/vpn"); await giftConnectDays(sql, userId, amount); }
    const least = Number(row.min_rub);
    return { kind: row.kind, text: `Промокод принят: ${promoGift(row.kind, amount)}${waits && least > 0 ? ` от ${least} ₽` : ""}` };
  });
}

// ---------- the admin panel ----------

export type AdminPromo = {
  code: string; kind: PromoKind; amount: number; title: string; maxUses: number | null; minRub: number; freshOnly: boolean;
  startsAt: number; endsAt: number | null; enabled: boolean; uses: number; given: number;
};
export async function listPromos(): Promise<AdminPromo[]> {
  const sql = await getSql();
  const rows = await sql.query<CodeRow & { given: string | number }>(
    `select ${COLUMNS}, (select coalesce(sum(u.given), 0) from promo_uses u where u.code = c.code and u.state = 'used')::bigint as given
     from promo_codes c order by c.created_at desc limit 200`);
  return rows.map((row) => ({
    code: row.code, kind: row.kind, amount: Number(row.amount), title: row.title, maxUses: row.max_uses === null ? null : Number(row.max_uses), minRub: Number(row.min_rub),
    freshOnly: row.fresh_only, startsAt: Number(row.starts_ms), endsAt: row.ends_ms === null ? null : Number(row.ends_ms), enabled: row.enabled, uses: Number(row.uses), given: Number(row.given),
  }));
}
export type PromoDraft = Pick<AdminPromo, "code" | "kind" | "amount" | "title" | "maxUses" | "minRub" | "freshOnly" | "endsAt" | "enabled"> & { fresh: boolean };
export async function savePromo(actorId: string, draft: PromoDraft) {
  const sql = await getSql();
  const values = [draft.code, draft.title, draft.maxUses, draft.minRub, draft.freshOnly, draft.endsAt, draft.enabled];
  if (draft.fresh) {
    // Eight small letters and digits belong to the codes of friends: the same word must not mean two things.
    const [taken] = await sql.query("select code from referral_codes where upper(code) = $1", [draft.code]);
    if (taken) refuse("Такой код уже занят приглашением участника");
    const made = await sql.query(
      `insert into promo_codes (code, title, max_uses, min_rub, fresh_only, ends_at, enabled, kind, amount, created_by)
       values ($1, $2, $3, $4, $5, to_timestamp($6::double precision / 1000), $7, $8, $9, $10) on conflict (code) do nothing returning code`, [...values, draft.kind, draft.amount, actorId]);
    if (!made.length) refuse("Такой промокод уже есть");
    return;
  }
  // What a code gives does not change after somebody has used it.
  await sql.query(
    `update promo_codes c set title = $2, max_uses = $3, min_rub = $4, fresh_only = $5, ends_at = to_timestamp($6::double precision / 1000), enabled = $7,
       kind = case when exists (select 1 from promo_uses u where u.code = c.code) then c.kind else $8 end,
       amount = case when exists (select 1 from promo_uses u where u.code = c.code) then c.amount else $9 end
     where c.code = $1`, [...values, draft.kind, draft.amount]);
}
export async function dropPromo(code: string) {
  const sql = await getSql();
  const [used] = await sql.query("select id from promo_uses where code = $1 limit 1", [code]);
  if (used) refuse("Кодом уже пользовались: выключите его, чтобы история осталась");
  await sql.query("delete from promo_codes where code = $1", [code]);
}
