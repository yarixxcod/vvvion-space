import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { pushBackLayer } from "@/lib/app-back";
import { appHas } from "@/lib/app-bridge";
import { ChevronRight, LockKeyhole, TicketPercent, X } from "lucide-react";
import { VubleCoin } from "@/components/yaronetic/vuble-coin";
import { useLang, useTx } from "@/lib/lang";
import { uiLocale } from "@/lib/ui-format";
import { haptic } from "@/lib/haptic";
import { PromoForm, PromoWaits, useWaitingPromo } from "@/components/yaronetic/promo-entry";
import { promoBonus } from "@/lib/pay/promo-core";

type Packages = {
  payment?: "ready" | "disabled" | "configuration_error" | "unavailable";
  minRub: number;
  baseVubPerRub: number;
  rateUntil?: string;
  rateVersion: string;
  maxRub: number;
  tiers: { id: string; fromRub: number; vubPerRub: number; label: string | null; bonusPct: number }[];
  presets: { rub: number; vubli: number; bonusPct: number; label: string | null; popular?: boolean }[];
};

type Phase = "choose" | "creating" | "invoice" | "paid" | "expired" | "error";

type Invoice = {
  id: string;
  status: string;
  rub: number;
  vubli?: { total: number; purchased: number; bonus: number };
  urls?: { bot?: string | null; miniApp?: string | null; web?: string | null };
  balance?: number;
};

function openPay(url: string) {
  if (!url.startsWith("https://")) return;
  if (appHas("openExternal")) {
    try {
      const opened = window.VvvionApp?.openExternal?.(url);
      if (opened !== false) return;
    } catch {
      /* the page stays put and we fall through */
    }
  }
  window.location.assign(url);
}

/** Counted here exactly as on the server, in whole numbers: a total ends with a zero, in favour of the one who pays. */
function topupGives(rub: number, packages: Pick<Packages, "tiers" | "baseVubPerRub">) {
  const tier = packages.tiers.reduce<Packages["tiers"][number] | null>((best, item) => (rub >= item.fromRub && (!best || item.fromRub >= best.fromRub) ? item : best), null);
  const sum = (rate: number) => Math.ceil((rub * Math.round(rate * 1000)) / 10_000) * 10;
  const total = sum(tier?.vubPerRub ?? packages.baseVubPerRub);
  return { total, bonus: Math.max(0, total - sum(packages.baseVubPerRub)), pct: tier?.bonusPct ?? 0 };
}

export function TopupSheet({
  open,
  onClose,
  returnTo,
  needVub,
  existingId,
  onPaid,
}: {
  open: boolean;
  onClose: () => void;
  returnTo: "shop" | "bank";
  needVub?: number;
  existingId?: string | null;
  onPaid?: (balance?: number) => void;
}) {
  const creating = useRef(false);
  const waiting = useWaitingPromo();
  const tx = useTx();
  const locale = uiLocale(useLang());
  const refused = tx({ ru: "CryptoBot отклонил подключение магазина. Администратору нужно проверить настройки Crypto Pay.", en: "CryptoBot refused the connection of the shop. An administrator has to check the Crypto Pay settings.", kk: "CryptoBot дүкен қосылымын қабылдамады. Әкімші Crypto Pay баптауларын тексеруі керек." });
  const attempt = useRef<{ rub: number; key: string } | null>(null);
  const [node, setNode] = useState<HTMLElement | null>(null);
  const [phase, setPhase] = useState<Phase>("choose");
  const [packages, setPackages] = useState<Packages | null>(null);
  const [picked, setPicked] = useState(0);
  const [own, setOwn] = useState("");
  const [coded, setCoded] = useState(false);
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [note, setNote] = useState("");
  const [verify, setVerify] = useState(false);
  const [stamp, setStamp] = useState(0);
  const rub = own ? Number(own) : picked;
  const promo = waiting && rub >= waiting.minRub ? waiting : null;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const paidRef = useRef(onPaid);
  paidRef.current = onPaid;

  useEffect(() => setNode(document.body), []);
  useEffect(() => {
    if (!open) return;
    return pushBackLayer(() => closeRef.current());
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let dead = false;
    void fetch("/api/vubli/packages")
      .then((res) => res.json())
      .then((body: Packages) => {
        if (!dead) setPackages(body);
      })
      .catch(() => undefined);
    return () => {
      dead = true;
    };
  }, [open, stamp]);
  // The rate is counted every hour; a sheet left open follows it.
  const until = packages?.rateUntil;
  useEffect(() => {
    if (!open || !until || phase !== "choose") return;
    const timer = window.setTimeout(() => setStamp((value) => value + 1), Math.max(30_000, Date.parse(until) - Date.now() + 3_000));
    return () => window.clearTimeout(timer);
  }, [open, until, phase]);

  // A purchase that lacks some Vubli asks for just enough; any other sum can still be chosen.
  useEffect(() => {
    if (!open || existingId || !needVub || needVub <= 0) return;
    let dead = false;
    void fetch(`/api/vubli/quote?needVub=${Math.ceil(needVub)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((body: { rub?: number } | null) => { if (!dead && body?.rub) setOwn(String(body.rub)); })
      .catch(() => undefined);
    return () => { dead = true; };
  }, [open, needVub, existingId]);
  useEffect(() => {
    if (packages) setPicked((now) => now || (packages.presets.find((item) => item.popular) ?? packages.presets[0])?.rub || 0);
  }, [packages]);

  useEffect(() => {
    if (!open || !existingId) return;
    setPhase("invoice");
    setInvoice({ id: existingId, status: "pending", rub: 0 });
  }, [open, existingId]);

  useEffect(() => {
    if (!open || phase !== "invoice" || !invoice?.id) return;
    let dead = false;
    async function poll() {
      try {
        const res = await fetch(`/api/vubli/topup/${invoice?.id}`);
        if (!res.ok) return;
        const body = (await res.json()) as Invoice;
        if (dead) return;
        setInvoice(body);
        if (body.status === "paid") {
          setPhase("paid");
          haptic("success");
          paidRef.current?.(body.balance);
        } else if (body.status === "expired" || body.status === "canceled" || body.status === "failed") {
          setPhase("expired");
        }
      } catch {
        /* the next tick retries */
      }
    }
    void poll();
    const timer = window.setInterval(() => void poll(), 3000);
    const wake = () => void poll();
    window.addEventListener("focus", wake);
    window.addEventListener("pageshow", wake);
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("vvvion-app-resume", wake);
    return () => {
      dead = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", wake);
      window.removeEventListener("pageshow", wake);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("vvvion-app-resume", wake);
    };
  }, [open, phase, invoice?.id]);

  async function create() {
    if (creating.current) return;
    creating.current = true;
    if (attempt.current?.rub !== rub) attempt.current = { rub, key: crypto.randomUUID() };
    setPhase("creating");
    setNote("");
    setVerify(false);
    try {
      const res = await fetch("/api/vubli/topup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ rub, returnTo, idempotencyKey: attempt.current.key, rateVersion: packages?.rateVersion }),
      });
      const body = (await res.json().catch(() => ({}))) as Invoice & { code?: string };
      if (!res.ok) attempt.current = null;
      if (body.code === "rate_changed") {
        setPhase("choose");
        setStamp((value) => value + 1);
        setNote(tx({ ru: "Курс обновился. Проверьте сумму и выставьте счёт ещё раз.", en: "The rate has changed. Check the amount and create the invoice again.", kk: "Бағам жаңарды. Соманы тексеріп, шотты қайта жасаңыз." }));
        return;
      }
      if (body.code === "topup_disabled" || res.status === 503) {
        setPhase("error");
        setNote(tx({ ru: "Пополнение ещё не включено на сервере.", en: "Top-ups are not switched on yet.", kk: "Толтыру серверде әлі қосылмаған." }));
        return;
      }
      if (body.code === "email_not_verified" || res.status === 403) {
        setPhase("choose");
        setVerify(true);
        setNote(tx({ ru: "Сначала подтвердите почту.", en: "Confirm your email first.", kk: "Алдымен поштаңызды растаңыз." }));
        return;
      }
      if (!res.ok || !body.id) {
        setPhase("error");
        setNote(body.code === "payment_configuration_error" ? refused
          : body.code === "provider_rate_limited" ? tx({ ru: "CryptoBot временно ограничил запросы. Попробуйте через минуту.", en: "CryptoBot limits requests for now. Try again in a minute.", kk: "CryptoBot сұрауларды уақытша шектеді. Бір минуттан кейін көріңіз." })
          : body.code === "daily_cap" ? tx({ ru: "Дневной предел пополнения исчерпан.", en: "The daily top-up limit is reached.", kk: "Күндік толтыру шегі таусылды." })
          : body.code === "rate_limited" ? tx({ ru: "Слишком много счетов. Подождите немного.", en: "Too many invoices. Wait a little.", kk: "Шот тым көп. Сәл күтіңіз." })
          : tx({ ru: "Счёт не создался. Попробуйте ещё раз.", en: "The invoice was not created. Try again.", kk: "Шот жасалмады. Қайта көріңіз." }));
        return;
      }
      setInvoice(body);
      setPhase("invoice");
    } catch {
      setPhase("error");
      setNote(tx({ ru: "Сеть не ответила. Повторная попытка проверит этот же счёт.", en: "The network did not answer. Another try checks this same invoice.", kk: "Желі жауап бермеді. Қайталау осы шотты тексереді." }));
    } finally {
      creating.current = false;
    }
  }

  if (!open || !node) return null;
  const gives = packages && rub > 0 ? topupGives(rub, packages) : null;
  const gift = gives && promo ? promoBonus(gives.total, promo.amount) : 0;
  const allowed = Boolean(packages) && rub >= (packages?.minRub ?? 0) && rub <= (packages?.maxRub ?? 0);
  const sum = (value: number) => value.toLocaleString(locale);
  const better = packages && own && allowed ? packages.tiers.find((tier) => tier.fromRub > rub && tier.bonusPct > 0) : null;
  const done = tx({ ru: "Готово", en: "Done", kk: "Дайын" });
  const statusText = phase === "paid" ? done : phase === "expired" ? tx({ ru: "Счёт закрыт", en: "The invoice is closed", kk: "Шот жабылды" }) : phase === "invoice" ? tx({ ru: "Ждём оплату", en: "Waiting for the payment", kk: "Төлемді күтудеміз" }) : note;
  return createPortal(
    <div className="vv-sheet-scrim fixed inset-0 z-[235] flex items-end sm:items-center sm:justify-center" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="topup-title"
        className="vv-sheet max-h-[92dvh] w-full overflow-y-auto px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:max-w-md"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex min-h-11 items-center gap-3">
          <h2 id="topup-title" className="min-w-0 flex-1 text-xl font-semibold tracking-tight">{tx({ ru: "Пополнить кошелёк", en: "Top up the wallet", kk: "Әмиянды толтыру" })}</h2>
          <button type="button" className="press grid size-11 shrink-0 place-items-center rounded-full bg-subtle text-muted" aria-label={tx({ ru: "Закрыть", en: "Close", kk: "Жабу" })} onClick={onClose}><X /></button>
        </div>
        <p className="sr-only" aria-live="polite">{statusText}</p>

        {phase === "choose" || phase === "creating" || phase === "error" ? (
          <div className="mt-3">
            <div className="grid grid-cols-2 gap-2.5">
              {packages ? packages.presets.map((preset) => {
                const on = !own && picked === preset.rub;
                return (
                  <button key={preset.rub} type="button" aria-pressed={on} onClick={() => { setPicked(preset.rub); setOwn(""); }}
                    className={`press min-h-[4.75rem] rounded-2xl border px-4 py-3 text-left tabular-nums ${on ? "border-accent bg-accent/12" : "border-transparent bg-subtle"}`}>
                    <span className="flex items-center justify-between gap-2"><span className="text-lg leading-6 font-semibold">{sum(preset.rub)} ₽</span>
                      {preset.bonusPct > 0 ? <span className="vv-topup-plus">+{preset.bonusPct}%</span> : null}</span>
                    <span className={`mt-0.5 flex items-center gap-1.5 text-sm ${on ? "text-fg" : "text-muted"}`}>{sum(preset.vubli)}<VubleCoin /></span>
                  </button>
                );
              }) : Array.from({ length: 6 }, (_, index) => <span key={index} className="h-[4.75rem] animate-pulse rounded-2xl bg-subtle" />)}
            </div>
            <label className={`vv-field mt-2.5 flex min-h-13 items-center gap-3 rounded-2xl border px-4 ${own ? "border-accent" : "border-line"}`}>
              <input inputMode="numeric" value={own} aria-label={tx({ ru: "Своя сумма в рублях", en: "Your own sum in rubles", kk: "Рубльмен өз сомаңыз" })} placeholder={tx({ ru: "Своя сумма", en: "Your own sum", kk: "Өз сомаңыз" })}
                onChange={(event) => setOwn(event.target.value.replace(/\D/g, "").replace(/^0+/, "").slice(0, 6))}
                className="min-w-0 flex-1 bg-transparent py-3 text-base tabular-nums outline-none placeholder:text-muted" />
              {packages ? <span className={`shrink-0 text-sm tabular-nums ${own && !allowed ? "text-danger" : "text-muted"}`}>{own && allowed ? "₽" : `${sum(packages.minRub)} – ${sum(packages.maxRub)} ₽`}</span> : null}
            </label>
            {better ? <p className="mt-1.5 px-1 text-xs text-muted">{tx({ ru: `От ${sum(better.fromRub)} ₽ бонус +${better.bonusPct}%`, en: `+${better.bonusPct}% bonus from ${sum(better.fromRub)} ₽`, kk: `${sum(better.fromRub)} ₽ бастап бонус +${better.bonusPct}%` })}</p> : null}
            {waiting ? <PromoWaits promo={waiting} className="mt-2.5" /> : (
              <>
                <button type="button" aria-expanded={coded} onClick={() => setCoded((value) => !value)} className="press mt-1 flex min-h-12 w-full items-center gap-3 px-1 text-left text-[.95rem]">
                  <TicketPercent className="text-accent" aria-hidden /><span className="flex-1">{tx({ ru: "Есть промокод или код друга?", en: "Have a promo code or a friend’s code?", kk: "Промокод не дос коды бар ма?" })}</span>
                  <ChevronRight className={`text-muted transition-transform ${coded ? "rotate-90" : ""}`} aria-hidden />
                </button>
                {coded ? <PromoForm autoFocus onDone={() => setCoded(false)} className="mb-3" /> : null}
              </>
            )}
            <div className="mt-1 flex min-h-12 items-center justify-between gap-3 border-t border-line pt-3">
              <span className="text-[.95rem] text-muted">{tx({ ru: "К зачислению", en: "You’ll receive", kk: "Есепке түседі" })}</span>
              <span className="flex items-center gap-1.5 text-lg font-semibold tabular-nums">{gives && allowed ? sum(gives.total + gift) : "—"}<VubleCoin />
                {gives && allowed && gives.bonus + gift > 0 ? <span className="vv-topup-plus ml-1 font-medium">+{sum(gives.bonus + gift)}</span> : null}</span>
            </div>
            {packages?.payment === "configuration_error" ? <p role="status" className="mt-2 rounded-xl border border-line bg-elev p-3 text-xs text-muted">{refused}</p> : packages?.payment === "unavailable" ? <p role="status" className="mt-2 text-xs text-muted">{tx({ ru: "CryptoBot сейчас не отвечает. Можно повторить попытку позже.", en: "CryptoBot does not answer now. You can try again later.", kk: "CryptoBot қазір жауап бермейді. Кейінірек қайталауға болады." })}</p> : null}
            {note ? <p className="mt-2 text-sm text-danger">{note}</p> : null}
            {verify ? <p className="mt-1 text-sm text-muted">{tx({ ru: "Письмо с кодом можно запросить в профиле: «Редактировать», затем «Вход и безопасность».", en: "Ask for the letter with a code in your profile: Edit, then Sign-in and security.", kk: "Коды бар хатты профильден сұраңыз: «Өңдеу», содан кейін «Кіру және қауіпсіздік»." })}</p> : null}
            <button type="button" disabled={phase === "creating" || !allowed} className="press mt-3 min-h-13 w-full rounded-2xl bg-accent text-base font-semibold text-accent-fg tabular-nums disabled:opacity-40" onClick={() => void create()}>
              {phase === "creating" ? tx({ ru: "Готовлю счёт…", en: "Preparing the bill…", kk: "Шот дайындалуда…" }) : allowed ? tx({ ru: `Оплатить ${sum(rub)} ₽`, en: `Pay ${sum(rub)} ₽`, kk: `${sum(rub)} ₽ төлеу` }) : tx({ ru: "Выберите сумму", en: "Choose a sum", kk: "Соманы таңдаңыз" })}
            </button>
            <p className="mt-3 flex items-center justify-center gap-2 text-center text-sm text-muted"><LockKeyhole className="size-4 shrink-0" aria-hidden />{tx({ ru: "Оплата через CryptoBot, баланс обновится сам", en: "Paid through CryptoBot, the balance updates by itself", kk: "Төлем CryptoBot арқылы, баланс өзі жаңарады" })}</p>
            <p className="mt-1.5 text-center text-xs leading-relaxed text-faint">{tx({ ru: "Вубли — игровая валюта сервиса, обратно на деньги не меняются.", en: "Vubli are the play currency of the service and are not exchanged back for money.", kk: "Вубль — сервистің ойын валютасы, ақшаға қайта айырбасталмайды." })}</p>
          </div>
        ) : null}

        {phase === "invoice" && invoice ? (
          <div className="mt-4">
            <p className="text-sm text-muted">{invoice.rub ? tx({ ru: `Счёт на ${invoice.rub} ₽.`, en: `An invoice for ${invoice.rub} ₽.`, kk: `${invoice.rub} ₽ шот.` }) : tx({ ru: "Счёт создан.", en: "The invoice is ready.", kk: "Шот жасалды." })} {tx({ ru: "Вубли появятся после оплаты, не после возврата на сайт.", en: "Vubli arrive after the payment, not after you return to the site.", kk: "Вубль сайтқа оралғанда емес, төлемнен кейін түседі." })}</p>
            {invoice.urls?.bot ? (
              <button type="button" className="press mt-4 min-h-11 w-full rounded-2xl bg-accent text-sm font-medium text-accent-fg" onClick={() => openPay(invoice.urls?.bot || "")}>
                {tx({ ru: "Открыть CryptoBot", en: "Open CryptoBot", kk: "CryptoBot ашу" })}
              </button>
            ) : (
              <p className="mt-3 text-sm text-muted">{tx({ ru: "Ждём статус счёта…", en: "Checking the invoice…", kk: "Шот күйін күтудеміз…" })}</p>
            )}
            {invoice.urls?.web ? (
              <button type="button" className="press mt-2 min-h-11 w-full rounded-2xl border border-line-strong text-sm" onClick={() => openPay(invoice.urls?.web || "")}>
                {tx({ ru: "Оплатить в браузере", en: "Pay in the browser", kk: "Браузерде төлеу" })}
              </button>
            ) : null}
          </div>
        ) : null}

        {phase === "paid" ? (
          <p className="mt-4 font-serif text-3xl">{done}</p>
        ) : null}
        {phase === "expired" ? <p className="mt-4 text-sm text-muted">{tx({ ru: "Счёт закрыт. Баланс не менялся. Можно выставить новый.", en: "The invoice is closed. The balance has not changed. You can create a new one.", kk: "Шот жабылды. Баланс өзгерген жоқ. Жаңасын жасауға болады." })}</p> : null}

        {phase === "paid" || phase === "expired" ? (
          <button type="button" className="press mt-4 min-h-12 w-full rounded-2xl bg-subtle text-sm font-medium" onClick={() => { if (phase === "paid") { onClose(); return; } attempt.current = null; setInvoice(null); setPhase("choose"); }}>
            {phase === "paid" ? tx({ ru: "Закрыть", en: "Close", kk: "Жабу" }) : tx({ ru: "Выбрать сумму", en: "Choose a sum", kk: "Соманы таңдау" })}
          </button>
        ) : null}
      </div>
    </div>,
    node,
  );
}
