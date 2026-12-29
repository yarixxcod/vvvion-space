import { loadMobileBank, loadMobileShop } from "./sections.server";
import { spoken } from "./circle.server";
import { mobileError } from "./http.server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** What the answers of the payment part mean, in words for a person. */
const SAID: Record<string, string> = {
  topup_disabled: "Пополнение сейчас выключено", amount_out_of_range: "Такую сумму пополнить нельзя", email_not_verified: "Сначала подтвердите почту в профиле",
  rate_changed: "Курс обновился. Проверьте сумму и повторите", rate_limited: "Слишком много счетов подряд. Подождите немного", daily_cap: "Достигнут дневной предел пополнения",
  provider_unavailable: "Платёжный сервис не ответил. Попробуйте позже", provider_rate_limited: "Платёжный сервис занят. Попробуйте через минуту", payment_configuration_error: "Платёжный сервис отклонил магазин. Напишите в поддержку", not_found: "Счёт не найден",
};
type Answer = { status: number; body: Record<string, unknown> };
function settled(answer: Answer) {
  if (answer.status < 400) return answer.body;
  const code = typeof answer.body.code === "string" ? answer.body.code : "", said = typeof answer.body.message === "string" ? answer.body.message : SAID[code] ?? "Не получилось. Попробуйте ещё раз";
  return mobileError(answer.status === 404 ? 404 : answer.status === 429 ? 429 : 422, said);
}

export async function mobileWallet(userId: string, query: URLSearchParams) {
  const bill = query.get("topup");
  if (bill !== null) { const { readOwnTopup } = await import("@/lib/pay/topup.server"); return settled(await readOwnTopup(userId, bill)); }
  return spoken(async () => {
    const [{ walletFor, REFERRAL }, { waitingPromo }, { readVubliRate }, { packagesBody }, { paymentAvailability }] = await Promise.all([
      import("@/lib/social/bank"), import("@/lib/pay/promo.server"), import("@/lib/pay/vubli-float.server"), import("@/lib/pay/vubli-rate"), import("@/lib/pay/readiness.server"),
    ]);
    // The wallet is opened first: a new account gets its number and its code here.
    const wallet = await walletFor(userId);
    const [base, promo, rate, payment] = await Promise.all([loadMobileBank(userId), waitingPromo(userId), readVubliRate(), paymentAvailability()]);
    const { presets, minRub, maxRub, tiers, rateVersion } = packagesBody(rate.perRubX1000, rate.version);
    return {
      ...base, balance: wallet.balance, free: wallet.free, number: wallet.card.pan, loan: wallet.loan, dailyAt: wallet.nextGrantAt, promo,
      invite: { ...base.invite, code: wallet.referralCode, reward: REFERRAL, people: wallet.invited },
      topup: { ready: payment === "ready", presets, minRub, maxRub, tiers, rateVersion },
    };
  });
}

export async function walletAct(userId: string, body: Record<string, unknown>, request: Request) {
  const word = (value: unknown, size: number) => (typeof value === "string" ? value.trim().slice(0, size) : "");
  switch (body.action) {
    case "topup": {
      const { clientIpHash, createTopup, parseCreateBody } = await import("@/lib/pay/topup.server");
      const input = parseCreateBody({ rub: body.rub, returnTo: "bank", idempotencyKey: body.order, rateVersion: body.rateVersion });
      if (!input) return mobileError(400, SAID.amount_out_of_range);
      return settled(await createTopup(userId, { ...input, ipHash: clientIpHash(request) }));
    }
    case "topup-cancel": { const { cancelOwnTopup } = await import("@/lib/pay/topup.server"); return settled(await cancelOwnTopup(userId, word(body.id, 64))); }
    case "code": return spoken(async () => (await import("@/lib/pay/promo.server")).redeemCode(userId, body.code));
  }
  return spoken(async () => {
    const bank = await import("@/lib/social/bank");
    switch (body.action) {
      case "find": { const { peopleQuery } = await import("@/lib/social/people-query"); return { people: await bank.bankPeople(userId, peopleQuery(word(body.query, 80))) }; }
      case "owner": { const pan = word(body.number, 30).replace(/\D/g, ""); if (!/^(?:\d{8}|\d{16})$/.test(pan)) mobileError(400, "Номер кошелька: 8 цифр"); return { person: await bank.walletOwner(userId, pan) }; }
      case "send": await bank.sendVubli(userId, bank.sendInput(body)); return { ok: true };
      case "loan": await bank.borrowVubli(userId, bank.loanInput(body.amount)); return { ok: true };
      case "repay": await bank.repayVubli(userId, bank.sumInput(body.amount)); return { ok: true };
      case "settle": await bank.settleVubli(userId); return { ok: true };
      default: return mobileError(400, "Действие не найдено");
    }
  });
}

/** The shelf and, for the one who is signed in, what is already theirs. */
export async function mobileShop(userId: string | null) {
  const shop = await loadMobileShop(userId);
  if (!userId) return shop;
  const quiet = async <T>(work: Promise<T>): Promise<T | null> => work.catch(() => null);
  const [premium, vpn, mega, promo] = await Promise.all([
    quiet(import("@/lib/social/premium").then((mod) => mod.readPremium(userId))), quiet(import("@/lib/social/vpn").then((mod) => mod.readShowcase(userId))),
    quiet(import("@/lib/social/mega").then((mod) => mod.readMegaOffer(userId))), quiet(import("@/lib/pay/promo.server").then((mod) => mod.waitingPromo(userId))),
  ]);
  // The programs for a computer show the gifts too; an older app reads only the shelf.
  const { getSql } = await import("@/lib/db");
  const gifts = await quiet((await getSql())<{ sku: string; title: string; note: string; price: number }>`select sku, title, note, price from shop_prices where section = 'gifts' and enabled = true order by price, title`);
  return {
    ...shop, gifts: (gifts ?? []).map((gift) => ({ ...gift, price: Number(gift.price), section: "gifts" })), promo, verified: premium?.verified ?? true,
    mine: { premium: premium?.active ? premium.until : null, vpn: vpn?.active ? vpn.until : null, mega: mega?.active ? mega.until : null },
  };
}
export async function shopAct(userId: string, body: Record<string, unknown>) {
  if (body.action === "gift") {
    if (typeof body.sku !== "string" || typeof body.to !== "string" || typeof body.order !== "string" || !UUID.test(body.order)) return mobileError(400, "Выберите подарок и получателя");
    const { sku, to, order } = body, note = typeof body.note === "string" ? body.note.slice(0, 300) : "";
    if (!sku.startsWith("gift:")) return mobileError(400, "Подарок не выбран");
    return spoken(async () => { const [{ sendGiftTo }, { normalizeHandle }] = await Promise.all([import("@/lib/social/gifts"), import("@/lib/social/handles")]); await sendGiftTo(userId, sku.slice(0, 80), normalizeHandle(to), note, order); return { ok: true }; });
  }
  if (body.action !== "buy" || typeof body.sku !== "string" || typeof body.order !== "string" || !UUID.test(body.order)) return mobileError(400, "Действие не найдено");
  const { purchaseSku } = await import("@/lib/pay/shop.server");
  return settled(await purchaseSku(userId, body.sku.slice(0, 80), body.order, body.count === undefined ? 1 : Number(body.count)));
}

// ---------- Connect ----------

/** The subscription of Connect, whole: the plan, the traffic, the devices and what can be bought. */
export async function connectDesk(userId: string) {
  return spoken(async () => {
    const { readShowcase } = await import("@/lib/social/vpn");
    const row = await readShowcase(userId);
    const link = (token: string | null) => (token ? `https://vvvion.space/api/vpn/${token}` : null);
    return {
      active: row.active, blocked: row.blocked, verified: row.verified, until: row.until, daysLeft: row.daysLeft, plan: row.plan, autoRenew: row.autoRenew, balance: row.balance, link: link(row.token),
      usedBytes: row.usedBytes, trafficBytes: row.trafficBytes, quotaReset: row.quotaReset, usageDays: row.usageDays, deviceCap: row.deviceCap,
      trial: row.trialAvailable ? { days: row.trialDays, trafficBytes: row.trialTraffic } : null,
      plans: row.plans.filter((plan) => plan.id !== "trial").map(({ id, title, price, days, trafficBytes, deviceCap, current, canSwitch, reason }) => ({ id, title, price, days, trafficBytes, deviceCap, current, canSwitch, reason })),
      devices: row.devices.filter((device) => !device.revoked).map(({ id, name, token, lastPull }) => ({ id, name, link: link(token), lastPull })),
      places: row.places.map(({ name, country, city, pingMs, reach, maintenance }) => ({ name, country, city, pingMs, reach, maintenance })),
    };
  });
}
/** The answers carry no links: they are kept for a while to survive a repeated request. The app reads the desk again. */
export async function connectAct(userId: string, body: Record<string, unknown>, request: Request) {
  return spoken(async () => {
    const vpn = await import("@/lib/social/vpn");
    const device = () => (typeof body.id === "string" && /^[A-Za-z0-9_-]{8,80}$/.test(body.id) ? body.id : mobileError(404, "Устройство не найдено"));
    switch (body.action) {
      case "buy": {
        if (typeof body.plan !== "string" || !/^[a-z0-9_-]{1,32}$/.test(body.plan) || typeof body.order !== "string" || !UUID.test(body.order)) return mobileError(400, "Тариф не найден");
        await vpn.purchaseVpn(userId, body.order, body.plan); break;
      }
      case "trial": await vpn.connectTrial(userId, request); break;
      case "renew": await vpn.renewConnect(userId, body.on === true); break;
      case "link": await vpn.newConnectLink(userId); break;
      case "device-add": await vpn.addConnectDevice(userId, vpn.deviceNameInput(body.name)); break;
      case "device-drop": await vpn.dropConnectDevice(userId, device()); break;
      case "device-link": await vpn.newDeviceLink(userId, device()); break;
      default: return mobileError(400, "Действие не найдено");
    }
    return { ok: true };
  });
}
export async function connectUsage(userId: string, body: Record<string, unknown>) {
  const { source, upload, download, link } = body;
  if (typeof source !== "string" || !/^[A-Za-z0-9-]{8,64}$/.test(source) || !Number.isSafeInteger(upload) || !Number.isSafeInteger(download) || Number(upload) < 0 || Number(download) < 0) return mobileError(400, "Некорректный отчёт");
  // The phone may use a subscription of somebody else: that traffic is not this person's.
  const token = typeof link === "string" && /^[A-Za-z0-9_-]{16,128}$/.test(link) ? link : mobileError(400, "Некорректный отчёт");
  const { getSql } = await import("@/lib/db");
  const own = await (await getSql())`select 1 from vpn_passes where token = ${token} and user_id = ${userId} union all select 1 from vpn_devices where token = ${token} and user_id = ${userId} and revoked_at is null limit 1`;
  if (!own.length) return { kept: false };
  return (await import("@/lib/social/vpn")).saveAppTraffic(userId, { source, upload: Number(upload), download: Number(download) });
}
