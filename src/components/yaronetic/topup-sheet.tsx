import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { pushBackLayer } from "@/lib/app-back";
import { appHas } from "@/lib/app-bridge";
import { fmtVub } from "@/lib/pay/format";
import { VubleIcon } from "@/components/yaronetic/vuble-coin";
import { useLang, useTx } from "@/lib/lang";
import { uiLocale } from "@/lib/ui-format";
import { haptic } from "@/lib/haptic";
import { PromoWaits, useWaitingPromo } from "@/components/yaronetic/promo-entry";
import { promoBonus } from "@/lib/pay/promo-core";

type Packages = {
  payment?: "ready" | "disabled" | "configuration_error" | "unavailable";
  minRub: number;
  baseVubPerRub: number;
  rateUntil?: string;
  maxRub: number;
  tiers: { id: string; fromRub: number; vubPerRub: number; label: string | null; bonusPct: number }[];
  presets: { rub: number; vubli: number; bonusPct: number; label: string | null; popular?: boolean }[];
};

type Quote = {
  rub: number;
  rateVersion: string;
  vubliTotal: number;
  vubliPurchased: number;
  vubliBonus: number;
  bonusPct: number;
  label: string | null;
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

function hint(rub: number, tiers: Packages["tiers"], locale: string, tx: ReturnType<typeof useTx>): string | null {
  const next = tiers.find((tier) => tier.fromRub > rub);
  if (!next) return null;
  const more = next.fromRub - rub;
  const rate = next.vubPerRub.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const sum = more.toLocaleString(locale);
  return tx({ ru: `Ещё ${sum} ₽ до курса ${rate}`, en: `${sum} ₽ more for the rate of ${rate}`, kk: `${rate} бағамына дейін тағы ${sum} ₽` });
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
  const [rub, setRub] = useState(300);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [note, setNote] = useState("");
  const [verify, setVerify] = useState(false);
  const [stamp, setStamp] = useState(0);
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

  useEffect(() => {
    if (!open) return;
    if (existingId) return;
    const query = needVub && needVub > 0 ? `needVub=${Math.ceil(needVub)}` : `rub=${rub}`;
    const timer = window.setTimeout(() => {
      void fetch(`/api/vubli/quote?${query}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((body: Quote | null) => {
          if (!body) return;
          setQuote(body);
          if (needVub && needVub > 0) setRub(body.rub);
        })
        .catch(() => undefined);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [open, rub, needVub, existingId, stamp]);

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
        body: JSON.stringify({ rub, returnTo, idempotencyKey: attempt.current.key, rateVersion: quote?.rub === rub ? quote.rateVersion : undefined }),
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
        <div className="flex items-center gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-2xl border border-line bg-subtle text-accent" aria-hidden="true">
            <VubleIcon className="size-6" />
          </span>
          <h2 id="topup-title" className="font-serif text-2xl tracking-tight">{tx({ ru: "Пополнить вубли", en: "Top up Vubli", kk: "Вубль толтыру" })}</h2>
        </div>
        <p className="mt-3 text-sm leading-relaxed text-muted">{tx({ ru: "Вубли — внутренняя единица сервиса. На деньги не меняются и не возвращаются. Оплата в крипте через CryptoBot, счёт в рублях.", en: "Vubli are an internal unit of the service. They cannot be exchanged for money or refunded. You pay in crypto through CryptoBot, the invoice is in rubles.", kk: "Вубль — қызметтің ішкі бірлігі. Ақшаға айырбасталмайды және қайтарылмайды. Төлем CryptoBot арқылы криптода, шот рубльмен." })}</p>
        <p className="sr-only" aria-live="polite">{statusText}</p>

        {phase === "choose" || phase === "creating" || phase === "error" ? (
          <div className="mt-4">
            <div className="grid grid-cols-2 gap-2 min-[360px]:grid-cols-4">
              {(packages?.presets ?? []).map((preset) => (
                <button
                  key={preset.rub}
                  type="button"
                  className={`press min-h-11 rounded-2xl border px-1 text-sm tabular-nums ${rub === preset.rub ? "border-line-strong bg-subtle" : "border-line bg-bg"}`}
                  aria-pressed={rub === preset.rub}
                  onClick={() => setRub(preset.rub)}
                >
                  {preset.rub} ₽
                </button>
              ))}
            </div>
            <label className="mt-3 block text-xs text-faint" htmlFor="topup-rub">{tx({ ru: "Своя сумма, ₽", en: "Your amount, ₽", kk: "Өз сомаңыз, ₽" })}</label>
            <input
              id="topup-rub"
              inputMode="numeric"
              value={String(rub)}
              onChange={(event) => {
                const next = Number(event.target.value.replace(/\D/g, "").slice(0, 6));
                if (Number.isInteger(next)) setRub(next);
              }}
              className="field mt-1 tabular-nums"
            />
            <div className="mt-3 rounded-2xl border border-line bg-subtle px-3 py-3">
              <p className="text-xs font-medium text-muted">{tx({ ru: "К зачислению", en: "You’ll receive", kk: "Есепке түседі" })}</p>
              <p className="mt-1 flex items-center gap-2 font-serif text-3xl tabular-nums"><VubleIcon className="shrink-0 text-accent" />{quote ? fmtVub(quote.vubliTotal + (promo ? promoBonus(quote.vubliTotal, promo.amount) : 0)) : "…"}</p>
              {packages ? <p className="text-sm text-muted">{tx({ ru: "Курс сейчас", en: "Rate now", kk: "Қазіргі бағам" })}: 1 ₽ = {packages.baseVubPerRub.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 3 })} {tx({ ru: "вуб", en: "vub", kk: "вуб" })}{until ? ` · ${tx({ ru: "до", en: "until", kk: "дейін" })} ${new Date(until).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })}` : ""}</p> : null}
              {quote?.label ? <p className="text-sm text-faint">{quote.label}</p> : null}
              {packages && rub > 0 ? <p className="mt-1 text-xs text-muted">{hint(rub, packages.tiers, locale, tx)}</p> : null}
            </div>
            {waiting ? <PromoWaits promo={waiting} className="mt-3" /> : null}
            {packages?.payment === "configuration_error" ? <p role="status" className="mt-3 rounded-xl border border-line bg-elev p-3 text-xs text-muted">{refused}</p> : packages?.payment === "unavailable" ? <p role="status" className="mt-3 text-xs text-muted">{tx({ ru: "CryptoBot сейчас не отвечает. Можно повторить попытку позже.", en: "CryptoBot does not answer now. You can try again later.", kk: "CryptoBot қазір жауап бермейді. Кейінірек қайталауға болады." })}</p> : null}
            {note ? <p className="mt-2 text-sm text-danger">{note}</p> : null}
            {verify ? <p className="mt-1 text-sm text-muted">{tx({ ru: "Письмо с кодом можно запросить в профиле: «Редактировать», затем «Вход и безопасность».", en: "Ask for the letter with a code in your profile: Edit, then Sign-in and security.", kk: "Коды бар хатты профильден сұраңыз: «Өңдеу», содан кейін «Кіру және қауіпсіздік»." })}</p> : null}
            <button type="button" disabled={phase === "creating"} className="press mt-4 min-h-11 w-full rounded-2xl bg-accent text-sm font-medium text-accent-fg disabled:opacity-40" onClick={() => void create()}>
              {phase === "creating" ? tx({ ru: "Выставляем счёт…", en: "Creating the invoice…", kk: "Шот жасалуда…" }) : tx({ ru: "Выставить счёт", en: "Create an invoice", kk: "Шот жасау" })}
            </button>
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

        <button type="button" className="press mt-3 min-h-11 w-full rounded-2xl text-sm text-muted" onClick={onClose}>
          {tx({ ru: "Закрыть", en: "Close", kk: "Жабу" })}
        </button>
      </div>
    </div>,
    node,
  );
}
