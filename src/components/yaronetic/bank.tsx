import { SectionUnavailable } from "@/components/yaronetic/section-unavailable";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ArrowDownLeft, ArrowUpRight, Banknote, Copy, Link2, Plus } from "lucide-react";
import { toast } from "sonner";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { PageLoader } from "@/components/yaronetic/page-loader";
import { PersonFace } from "@/components/yaronetic/person-face";
import { CryptoDesk } from "@/components/yaronetic/crypto-desk";
import { TopupSheet } from "@/components/yaronetic/topup-sheet";
import { BankCoin } from "@/components/yaronetic/bank-coin";
import { VubleIcon } from "@/components/yaronetic/vuble-coin";
import "./bank.css";
import { fmtRubApprox } from "@/lib/pay/format";
import { txNow, useTx } from "@/lib/lang";
import { searchBankPeople, findCardOwner, getBank, repayLoan, settleLoan, takeLoan, transferWoobli, type BankCard, type BankPerson, type BankSnapshot } from "@/lib/social/bank";
import { wholeVubles, repayHint, transferHint } from "@/lib/social/amount";
import { claimDaily } from "@/lib/social/checkin";
import { HumanCheck } from "@/components/yaronetic/human-check";
import { listFriends, type Person } from "@/lib/social/messenger";
import { haptic } from "@/lib/haptic";
import { isNetworkError, loadError } from "@/lib/load-error";

function waitLabel(ts: number, tx: ReturnType<typeof useTx>) {
  const left = ts - Date.now();
  if (left <= 0) return tx({ ru: "уже можно", en: "available now", kk: "қазір алуға болады" });
  const hours = Math.floor(left / 3_600_000);
  const minutes = Math.floor((left % 3_600_000) / 60_000);
  if (hours > 0) return tx({ ru: `через ${hours} ч ${minutes} мин`, en: `in ${hours}h ${minutes}m`, kk: `${hours} сағ ${minutes} мин кейін` });
  return tx({ ru: `через ${Math.max(1, minutes)} мин`, en: `in ${Math.max(1, minutes)} min`, kk: `${Math.max(1, minutes)} мин кейін` });
}

function when(value: string | number, locale: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

function grouped(pan: string) {
  return pan.replace(/(\d{4})(?=\d)/g, "$1 ");
}

function CardSkin({ id, shift, back }: { id: string; shift: number; back?: boolean }) {
  return (
    <svg viewBox="0 0 340 214" className="absolute inset-0 h-full w-full" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-bg`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#2a2236" />
          <stop offset="0.48" stopColor="#141218" />
          <stop offset="1" stopColor="#3a314c" />
        </linearGradient>
        <radialGradient id={`${id}-glow`} cx="0.9" cy="0.05" r="0.85">
          <stop offset="0" stopColor="#c4b5e8" stopOpacity="0.5" />
          <stop offset="1" stopColor="#c4b5e8" stopOpacity="0" />
        </radialGradient>
        <pattern id={`${id}-lines`} width="7" height="7" patternUnits="userSpaceOnUse">
          <path d="M0 7 L7 0" stroke="#f6f1e8" strokeOpacity="0.045" />
        </pattern>
      </defs>
      <rect width="340" height="214" rx="22" fill={`url(#${id}-bg)`} />
      <rect width="340" height="214" rx="22" fill={`url(#${id}-glow)`} />
      <rect width="340" height="214" rx="22" fill={`url(#${id}-lines)`} />
      <circle cx={268 + (shift % 18)} cy="28" r="78" fill="#c4b5e8" opacity="0.13" />
      <circle cx="18" cy="200" r="54" fill="#e6d3b0" opacity="0.08" />
      <path
        d={`M-8 ${148 + (shift % 12)}c70-46 130-8 190-28s80-6 160 18`}
        fill="none"
        stroke="#f6f1e8"
        strokeOpacity="0.18"
        strokeWidth="1.2"
      />
      <path
        d={`M-8 ${162 + (shift % 8)}c80-30 140 8 200-8s90 4 160 22`}
        fill="none"
        stroke="#c4b5e8"
        strokeOpacity="0.28"
        strokeWidth="1"
      />
      <g transform="translate(286,34)" fill="none" stroke="#f6f1e8" strokeOpacity="0.75" strokeWidth="1.6" strokeLinecap="round" style={back ? { display: "none" } : undefined}>
        <path d="M2 10a8 8 0 0 1 8-8" />
        <path d="M2 10a12 12 0 0 1 12-12" />
        <path d="M2 10a16 16 0 0 1 16-16" />
      </g>
      <g transform="translate(28,74)" style={back ? { display: "none" } : undefined}>
        <rect width="44" height="32" rx="6" fill="#e8d7b4" />
        <path d="M0 11h44M0 21h44M15 0v32M29 0v32" stroke="#b89b6a" strokeWidth="1" />
      </g>
    </svg>
  );
}

function WoobliCard({ card }: { card: BankCard }) {
  const tx = useTx();
  const id = useId().replace(/:/g, "");
  const [flipped, setFlipped] = useState(false);
  const shift = Number(card.pan.slice(-2)) || 8;
  return (
    <div className="[perspective:1400px]">
      <button
        type="button"
        data-no-swipe
        className="mx-auto block w-full max-w-[26rem] text-left"
        aria-pressed={flipped}
        aria-label={flipped ? tx({ ru: "Показать лицевую сторону карты", en: "Show front of card", kk: "Картаның алдыңғы бетін көрсету" }) : tx({ ru: "Показать код на обороте", en: "Show the code on the back", kk: "Артқы бетіндегі кодты көрсету" })}
        onPointerDown={(event) => {
          event.currentTarget.dataset.x = String(event.clientX);
        }}
        onPointerUp={(event) => {
          const start = Number(event.currentTarget.dataset.x || event.clientX);
          if (Math.abs(event.clientX - start) >= 40) {
            event.currentTarget.dataset.swipe = "1";
            setFlipped((value) => !value);
            haptic("selection");
          }
        }}
        onClick={(event) => {
          if (event.currentTarget.dataset.swipe === "1") {
            event.currentTarget.dataset.swipe = "";
            return;
          }
          setFlipped((value) => !value);
          haptic("selection");
        }}
      >
        <div
          className="relative aspect-[1.586/1] w-full transition-transform duration-700 [transform-style:preserve-3d]"
          style={{ transform: flipped ? "rotateY(180deg)" : undefined }}
        >
          <div className="absolute inset-0 overflow-hidden rounded-[1.35rem] shadow-[0_22px_40px_-28px_rgba(0,0,0,0.85)] [backface-visibility:hidden]">
            <CardSkin id={id} shift={shift} />
            <div className="pointer-events-none absolute inset-0 flex flex-col justify-between p-5 text-[#f6f1e8]">
              <div className="flex items-baseline gap-2">
                <span className="font-serif text-3xl leading-none italic">В</span>
                <span className="text-xs tracking-[0.32em] text-[#f6f1e8]/70">VVVION</span>
              </div>
              <div>
                <p className="font-mono text-[0.95rem] tracking-[0.14em] sm:text-lg sm:tracking-[0.18em]">{grouped(card.pan)}</p>
                <div className="mt-3 flex items-end justify-between gap-3 text-xs tracking-[0.14em] uppercase">
                  <span className="min-w-0 truncate">{card.holder}</span>
                  <span className="shrink-0 tabular-nums">{card.exp}</span>
                </div>
              </div>
            </div>
          </div>
          <div className="absolute inset-0 overflow-hidden rounded-[1.35rem] shadow-[0_22px_40px_-28px_rgba(0,0,0,0.85)] [transform:rotateY(180deg)] [backface-visibility:hidden]">
            <CardSkin id={`${id}b`} shift={shift + 7} back />
            <div className="absolute inset-x-0 top-[18%] h-11 bg-black/80" />
            <div className="absolute inset-x-5 top-[48%] flex items-center gap-3">
              <div className="h-9 flex-1 rounded-md bg-[#efe6d6]/90" />
              <div className="grid h-9 min-w-14 place-items-center rounded-md bg-white px-2 font-mono text-sm tracking-[0.2em] text-[#1b1526]">
                {card.cvv}
              </div>
            </div>
            <p className="absolute inset-x-5 bottom-4 text-xs tracking-[0.18em] text-[#f6f1e8]/60 uppercase">
              {tx({ ru: "Игрушечная карта · вубли", en: "Play card · Vubles", kk: "Ойын картасы · вубль" })}
            </p>
          </div>
        </div>
      </button>
    </div>
  );
}

export function Bank() {
  const tx = useTx();
  const locale = tx({ ru: "ru-RU", en: "en-GB", kk: "kk-KZ" });
  const navigate = useNavigate();
  const search = useSearch({ strict: false });
  const [people, setPeople] = useState<BankPerson[]>([]);
  const [finding, setFinding] = useState(false);
  const [peopleError, setPeopleError] = useState(false);
  const [bank, setBank] = useState<BankSnapshot | null>(null);
  const [span, setSpan] = useState<5 | 30>(5);
  const [error, setError] = useState<string | null>(null);
  const [rail, setRail] = useState<"card" | "friend">("friend");
  const [friends, setFriends] = useState<Person[] | null>(null);
  const [friendQuery, setFriendQuery] = useState("");
  const [pan, setPan] = useState("");
  const [picked, setPicked] = useState<BankPerson | null>(null);
  const [amount, setAmount] = useState("100");
  const [proof, setProof] = useState("");
  const [resetKey, setResetKey] = useState(0);
  const [note, setNote] = useState("");
  const [payback, setPayback] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [desk, setDesk] = useState<"pay" | "loan" | null>(null);
  const [origin, setOrigin] = useState("");
  const [topupOpen, setTopupOpen] = useState(false);
  const [history, setHistory] = useState<{ id: string; status: string; rub: number; vubliTotal: number; createdAt: string }[]>([]);

  async function load(next = span) {
    const row = await getBank({ data: { days: next } });
    setBank(row);
    setError(null);
    return row;
  }

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  useEffect(() => {
    let dead = false;
    void fetch("/api/vubli/topups")
      .then((res) => (res.ok ? res.json() : { items: [] }))
      .then((body: { items?: { id: string; status: string; rub: number; vubliTotal: number; createdAt: string }[] }) => {
        if (!dead) setHistory(body.items ?? []);
      })
      .catch(() => undefined);
    return () => {
      dead = true;
    };
  }, [bank?.balance]);

  useEffect(() => {
    let cancelled = false;
    void getBank({ data: { days: span } })
      .then((next) => {
        if (!cancelled) setBank(next);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : txNow({ ru: "Банк сейчас закрыт", en: "The bank is unavailable", kk: "Банк қазір қолжетімсіз" }));
      });
    return () => {
      cancelled = true;
    };
  }, [span]);

  useEffect(() => {
    if (desk !== "pay" || rail !== "friend") return;
    let cancelled = false;
    void listFriends()
      .then((rows) => {
        if (!cancelled) setFriends(rows);
      })
      .catch(() => {
        if (!cancelled) setFriends([]);
      });
    return () => {
      cancelled = true;
    };
  }, [desk, rail]);

  useEffect(() => {
    setPicked(null);
    setPeople([]);
    setPeopleError(false);
    if (desk !== "pay" || rail !== "friend" || friendQuery.trim().replace(/^@/, "").length < 2) { setFinding(false); return; }
    let active = true;
    setFinding(true);
    const timer = window.setTimeout(() => {
      void searchBankPeople({ data: { query: friendQuery } }).then((rows) => { if (active) setPeople(rows); })
        .catch(() => { if (active) setPeopleError(true); }).finally(() => { if (active) setFinding(false); });
    }, 250);
    return () => { active = false; window.clearTimeout(timer); };
  }, [friendQuery, desk, rail]);

  useEffect(() => {
    if (rail !== "card") return;
    const digits = pan.replace(/\D/g, "");
    if (digits.length !== 16) {
      setPicked(null);
      return;
    }
    let cancelled = false;
    void findCardOwner({ data: digits })
      .then((person) => {
        if (!cancelled) setPicked(person);
      })
      .catch(() => {
        if (!cancelled) setPicked(null);
      });
    return () => {
      cancelled = true;
    };
  }, [pan, rail]);

  useEffect(() => {
    const refresh = () => { void load().catch(() => undefined); };
    window.addEventListener("vv-wallet-refresh", refresh);
    return () => window.removeEventListener("vv-wallet-refresh", refresh);
  }, [span]);

  async function send() {
    if (!picked || busy || lock.current || !bank) return;
    if (transferHint(amount, bank.balance) !== "ok") return;
    const sum = wholeVubles(amount.trim());
    if (sum == null) return;
    lock.current = true;
    if (!window.confirm(tx({ ru: `Перевести ${sum} вублей для ${picked.name}?`, en: `Send ${sum} Vubles to ${picked.name}?`, kk: `${picked.name} алушысына ${sum} вубль аудару керек пе?` }))) {
      lock.current = false;
      return;
    }
    setBusy(true);
    try {
      await transferWoobli({ data: { toId: picked.id, amount: sum, note } });
      await load(span);
      setNote("");
      setPan("");
      setFriendQuery("");
      setPicked(null);
      toast(tx({ ru: "Перевод прошёл", en: "Transfer complete", kk: "Аударым орындалды" }));
      haptic("success");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : tx({ ru: "Перевод не прошёл", en: "Transfer failed", kk: "Аударым орындалмады" }));
      haptic("error");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  async function borrow(amount: number) {
    if (busy || lock.current) return;
    lock.current = true;
    if (!window.confirm(tx({ ru: `Взять ${amount} вублей на 7 дней? Сумму нужно вернуть. Если срок выйдет, она спишется с карты целиком, даже в минус.`, en: `Borrow ${amount} Vubles for 7 days? The amount must be repaid. If overdue, the full amount will be charged to the card, even if the balance goes negative.`, kk: `${amount} вубльді 7 күнге қарызға алу керек пе? Соманы қайтару қажет. Мерзімі өтсе, баланс теріс болса да, сома картадан толық шегеріледі.` }))) {
      lock.current = false;
      return;
    }
    setBusy(true);
    try {
      await takeLoan({ data: { amount } });
      await load(span);
      setDesk("loan");
      toast(tx({ ru: "Кредит на карте. Верните его за 7 дней.", en: "Loan added to your card. Repay it within 7 days.", kk: "Несие картаға түсті. Оны 7 күн ішінде қайтарыңыз." }));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : tx({ ru: "Кредит не открылся", en: "Could not take out the loan", kk: "Несие рәсімделмеді" }));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  async function repayPart() {
    if (busy || lock.current || !bank?.loan) return;
    if (repayHint(payback, bank.balance, bank.loan.left) !== "ok") return;
    const sum = wholeVubles(payback.trim());
    if (sum == null) return;
    lock.current = true;
    setBusy(true);
    try {
      await repayLoan({ data: { amount: sum } });
      await load(span);
      setPayback("");
      toast(tx({ ru: "Часть кредита возвращена", en: "Partial loan repayment complete", kk: "Несиенің бір бөлігі қайтарылды" }));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : tx({ ru: "Возврат не прошёл", en: "Repayment failed", kk: "Қарызды қайтару сәтсіз аяқталды" }));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  async function repayAllMinus() {
    if (busy || lock.current || !bank?.loan) return;
    lock.current = true;
    if (!window.confirm(tx({ ru: `Списать ${bank.loan.left} вублей с карты целиком? Если вублей не хватит, баланс уйдёт в минус.`, en: `Charge the full ${bank.loan.left} Vubles to the card? If funds are insufficient, the balance will go negative.`, kk: `Картадан ${bank.loan.left} вубльді толық шегеру керек пе? Қаражат жетпесе, баланс теріс болады.` }))) {
      lock.current = false;
      return;
    }
    setBusy(true);
    try {
      await settleLoan();
      await load(span);
      setPayback("");
      toast(tx({ ru: "Кредит закрыт", en: "Loan repaid", kk: "Несие толық өтелді" }));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : tx({ ru: "Списание не прошло", en: "Charge failed", kk: "Сома шегерілмеді" }));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  async function copyLink() {
    if (!bank || !origin) return;
    try {
      await navigator.clipboard.writeText(`${origin}/r/${bank.referralCode}`);
      toast(tx({ ru: "Ссылка скопирована", en: "Link copied", kk: "Сілтеме көшірілді" }));
    } catch {
      toast.error(tx({ ru: "Не удалось скопировать", en: "Could not copy", kk: "Көшіру мүмкін болмады" }));
    }
  }

  async function copyPan() {
    if (!bank) return;
    try {
      await navigator.clipboard.writeText(grouped(bank.card.pan));
      toast(tx({ ru: "Номер скопирован", en: "Card number copied", kk: "Карта нөмірі көшірілді" }));
    } catch {
      toast.error(tx({ ru: "Не удалось скопировать", en: "Could not copy", kk: "Көшіру мүмкін болмады" }));
    }
  }

  if (error && isNetworkError(error)) return <SectionUnavailable retry={() => void load().catch((err) => setError(err instanceof Error ? err.message : tx({ ru: "Банк сейчас закрыт", en: "The bank is unavailable", kk: "Банк қазір қолжетімсіз" })))} />;
  if (error) {
    return (
      <div className="p-4">
        <p className="text-sm text-danger">{loadError(error, tx({ ru: "Банк сейчас закрыт", en: "The bank is unavailable", kk: "Банк қазір қолжетімсіз" }))}</p>
        <button type="button" className="press mt-3 h-10 rounded-xl border border-line px-3 text-sm" onClick={() => void load().catch((err) => setError(err instanceof Error ? err.message : tx({ ru: "Банк сейчас закрыт", en: "The bank is unavailable", kk: "Банк қазір қолжетімсіз" })))}>
          {tx({ ru: "Повторить", en: "Retry", kk: "Қайталау" })}
        </button>
      </div>
    );
  }

  if (!bank) return <PageLoader />;

  return (
    <div className="vv-bank-page h-full overflow-y-auto px-3 py-4 lg:px-6 lg:py-6">
      <div className="mx-auto grid w-full max-w-6xl gap-4">
      <div className="flex min-w-0 flex-col gap-4 lg:grid lg:grid-cols-[minmax(16.5rem,22rem)_minmax(0,1fr)] lg:items-start lg:gap-x-6">
      <section className="vv-bank-hero order-1 lg:order-none lg:col-span-2">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
          <div className="min-w-0">
            <p className="mb-2 text-[11px] font-semibold tracking-[0.24em] text-accent">VVVION</p>
            <h2 className="text-xs font-semibold tracking-[0.14em] text-muted uppercase">
              {tx({ ru: "Баланс вублей", en: "Vuble balance", kk: "Вубль балансы" })}
            </h2>
            <p className="vv-bank-balance mt-2 font-serif leading-none tracking-tight tabular-nums">{bank.balance.toLocaleString(locale)}</p>
            <p className="mt-2 text-xs text-muted">{fmtRubApprox(bank.balance)}</p>
          </div>
          <BankCoin paused={topupOpen || (search.place === "bank" && Boolean(search.topup))} />
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
          <button type="button" className="press inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-accent px-4 text-sm font-semibold text-accent-fg" onClick={() => setTopupOpen(true)}>
            <Plus className="size-4 shrink-0" aria-hidden="true" />
            {tx({ ru: "Пополнить вубли", en: "Top up Vubles", kk: "Вубль қорын толықтыру" })}
          </button>
          <span className="text-xs text-muted">{tx({ ru: "Карта", en: "Card", kk: "Карта" })} ··· {bank.card.pan.slice(-4)}</span>
        </div>
        {bank.balance < 0 ? (
          <p className="mt-3 text-xs text-danger">{tx({ ru: "Баланс ниже нуля, траты закрыты", en: "Balance is below zero; spending is disabled", kk: "Баланс теріс, жұмсау мүмкін емес" })}</p>
        ) : null}
        {bank.nextGrantAt > Date.now() ? (
          <p className="mt-3 flex min-w-0 items-center gap-2 border-t border-line pt-3 text-xs text-muted">
            <VubleIcon className="shrink-0 text-accent" />
            {tx({ ru: "ещё 100", en: "another 100", kk: "тағы 100" })} {waitLabel(bank.nextGrantAt, tx)}
          </p>
        ) : null}
        {bank.nextGrantAt <= Date.now() ? (
          <div className="mt-3 space-y-2 border-t border-line pt-3">
            <HumanCheck resetKey={resetKey} onPayload={setProof} />
            <button
              type="button"
              disabled={busy}
              className="press h-10 rounded-xl bg-accent px-3 text-sm font-medium text-accent-fg disabled:opacity-40"
              onClick={() => {
                if (!proof) {
                  toast.error(tx({ ru: "Подтвердите, что вы не робот.", en: "Confirm that you are not a robot.", kk: "Робот емес екеніңізді растаңыз." }));
                  return;
                }
                setBusy(true);
                void claimDaily({ data: { proof } })
                  .then(async (result) => {
                    setProof("");
                    setResetKey((value) => value + 1);
                    await load(span);
                    toast(result.status === "opened" ? tx({ ru: "Карта открыта", en: "Card opened", kk: "Карта ашылды" }) : result.status === "granted" ? tx({ ru: "100 вублей на карте", en: "100 Vubles added to your card", kk: "Картаға 100 вубль қосылды" }) : tx({ ru: "Дневные 100 уже забраны", en: "You already claimed today's 100", kk: "Бүгінгі 100 вубльді алып қойдыңыз" }));
                    haptic(result.status === "granted" || result.status === "opened" ? "success" : "warning");
                  })
                  .catch((err: unknown) => {
                    setProof("");
                    setResetKey((value) => value + 1);
                    toast.error(err instanceof Error ? err.message : tx({ ru: "Не получилось забрать", en: "Could not claim the reward", kk: "Сыйақыны алу мүмкін болмады" }));
                    haptic("error");
                  })
                  .finally(() => setBusy(false));
              }}
            >
              {tx({ ru: "Забрать 100", en: "Claim 100", kk: "100 алу" })}
            </button>
          </div>
        ) : null}
      </section>

      <div className="order-2 min-w-0 space-y-3 lg:sticky lg:top-4 lg:order-none lg:col-start-1 lg:row-start-2">
        <WoobliCard card={bank.card} />
        <p className="text-center text-sm text-muted">{tx({ ru: "Нажмите карту — код на обороте", en: "Tap the card to see the code on the back", kk: "Артқы жағындағы кодты көру үшін картаны басыңыз" })}</p>
        <div className="vv-bank-panel flex flex-wrap justify-evenly gap-2">
          <RoundButton label={tx({ ru: "Перевести", en: "Transfer", kk: "Аудару" })} pressed={desk === "pay"} onClick={() => setDesk((value) => (value === "pay" ? null : "pay"))}>
            <ArrowUpRight className="size-5" />
          </RoundButton>
          <RoundButton label={tx({ ru: "Кредит", en: "Loan", kk: "Несие" })} pressed={desk === "loan"} onClick={() => setDesk((value) => (value === "loan" ? null : "loan"))}>
            <Banknote className="size-4" />
          </RoundButton>
          <RoundButton label={tx({ ru: "Номер", en: "Number", kk: "Нөмір" })} onClick={() => void copyPan()}>
            <Copy className="size-4" />
          </RoundButton>
        </div>
      </div>

      <div className="order-3 flex min-w-0 flex-col gap-4 lg:order-none lg:col-start-2 lg:row-start-2">

      {history.length ? (
        <section className="vv-bank-panel">
          <p className="text-xs tracking-[0.22em] text-faint">{tx({ ru: "История пополнений", en: "Top-up history", kk: "Толықтыру тарихы" })}</p>
          <ul className="mt-2 space-y-2 text-sm">
            {history.map((item) => (
              <li key={item.id} className="flex items-baseline justify-between gap-3">
                <span>{item.rub.toLocaleString(locale)} ₽ · {item.status === "paid" ? tx({ ru: "оплачен", en: "paid", kk: "төленген" }) : item.status === "pending" ? tx({ ru: "ждёт", en: "pending", kk: "күтілуде" }) : item.status}</span>
                <span className="tabular-nums text-faint">{item.status === "paid" ? `+${item.vubliTotal}` : ""}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <TopupSheet
        open={topupOpen || (search.place === "bank" && Boolean(search.topup))}
        existingId={search.place === "bank" ? search.topup : null}
        returnTo="bank"
        onClose={() => {
          setTopupOpen(false);
          if (search.topup) void navigate({ to: "/", search: (prev) => ({ ...prev, topup: undefined }), replace: true });
        }}
        onPaid={() => void load(span)}
      />

      {desk === "pay" ? (
        <section className="vv-bank-panel">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-medium">{tx({ ru: "Перевод", en: "Transfer", kk: "Аударым" })}</h3>
            <div className="flex rounded-xl bg-subtle p-0.5 text-xs">
              <button
                type="button"
                className={rail === "friend" ? "press h-8 rounded-lg bg-elev px-2.5" : "press h-8 rounded-lg px-2.5 text-muted"}
                onClick={() => {
                  setRail("friend");
                  setPicked(null);
                  setPan("");
                }}
              >
                {tx({ ru: "Другу", en: "To a friend", kk: "Досқа" })}
              </button>
              <button
                type="button"
                className={rail === "card" ? "press h-8 rounded-lg bg-elev px-2.5" : "press h-8 rounded-lg px-2.5 text-muted"}
                onClick={() => {
                  setRail("card");
                  setPicked(null);
                }}
              >
                {tx({ ru: "По карте", en: "By card number", kk: "Карта нөмірі арқылы" })}
              </button>
            </div>
          </div>
          {rail === "friend" ? (
            <div className="mt-2">
              <input
                className="field"
                value={friendQuery}
                placeholder={tx({ ru: "Имя или @username", en: "Name or @username", kk: "Аты немесе @username" })}
                aria-label={tx({ ru: "Поиск получателя перевода", en: "Find a transfer recipient", kk: "Аударым алушысын іздеу" })}
                onChange={(event) => setFriendQuery(event.target.value)}
              />
              <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto">
                {(friendQuery.trim().replace(/^@/, "").length >= 2 ? people : friends ?? [])
                  .map((person) => (
                    <li key={person.id}>
                      <button
                        type="button"
                        className={picked?.id === person.id ? "press flex w-full items-center gap-2 rounded-xl bg-subtle px-2 py-1.5 text-left" : "press flex w-full items-center gap-2 rounded-xl px-2 py-1.5 text-left hover:bg-subtle"}
                        onClick={() => setPicked(person)}
                      >
                        <PersonFace name={person.name} image={person.image} size={28} userId={person.id} />
                        <span className="min-w-0"><span className="block truncate text-sm">{person.name}</span>{person.handle ? <span className="block truncate text-xs text-faint">@{person.handle}</span> : null}</span>
                      </button>
                    </li>
                  ))}
              </ul>
              {finding ? <p role="status" className="mt-2 text-xs text-muted">{tx({ ru: "Ищем получателя…", en: "Finding recipient…", kk: "Алушы ізделуде…" })}</p> : peopleError ? <p role="alert" className="mt-2 text-xs text-muted">{tx({ ru: "Поиск недоступен. Повторите запрос.", en: "Search is unavailable. Try again.", kk: "Іздеу қолжетімсіз. Қайталап көріңіз." })}</p> : friendQuery.trim().replace(/^@/, "").length >= 2 && people.length === 0 ? <p className="mt-2 text-xs text-faint">{tx({ ru: "Никого не нашли.", en: "No results found.", kk: "Ешкім табылмады." })}</p> : null}
              {!friendQuery && friends && friends.length === 0 ? <p className="mt-2 text-xs text-faint">{tx({ ru: "Друзей пока нет. Добавьте человека в сообщениях.", en: "No friends yet. Add someone in Messages.", kk: "Достар жоқ. Хабарламалар бөлімінде адам қосыңыз." })}</p> : null}
              {friends === null ? <PageLoader compact /> : null}
            </div>
          ) : (
            <label className="mt-2 block text-xs text-faint">
              {tx({ ru: "Номер карты", en: "Card number", kk: "Карта нөмірі" })}
              <input
                className="field mt-1 font-mono tabular-nums tracking-wide"
                inputMode="numeric"
                value={pan.replace(/\D/g, "").replace(/(\d{4})(?=\d)/g, "$1 ").trim()}
                placeholder="7770 0000 0000 0000"
                onChange={(event) => setPan(event.target.value.replace(/\D/g, "").slice(0, 16))}
              />
            </label>
          )}
          {picked ? (
            <p className="mt-2 flex items-center gap-2 text-sm">
              <PersonFace name={picked.name} image={picked.image} size={24} userId={picked.id} />
              {tx({ ru: "Получатель", en: "Recipient", kk: "Алушы" })}: {picked.name}{picked.handle ? ` (@${picked.handle})` : ""}
            </p>
          ) : rail === "card" && pan.replace(/\D/g, "").length === 16 ? (
            <p className="mt-2 text-xs text-faint">{tx({ ru: "Такой карты нет", en: "Card not found", kk: "Карта табылмады" })}</p>
          ) : null}
          <div className="mt-2 grid grid-cols-[minmax(5rem,7rem)_minmax(0,1fr)] gap-2">
            <label className="block text-xs text-faint">
              {tx({ ru: "Сумма", en: "Amount", kk: "Сома" })}
              <input
                className="field mt-1 tabular-nums"
                inputMode="numeric"
                value={amount}
                maxLength={6}
                onChange={(event) => setAmount(event.target.value.slice(0, 12))}
              />
            </label>
            <label className="block text-xs text-faint">
              {tx({ ru: "Заметка", en: "Note", kk: "Ескертпе" })}
              <input className="field mt-1" value={note} maxLength={80} placeholder={tx({ ru: "Необязательно", en: "Optional", kk: "Міндетті емес" })} onChange={(event) => setNote(event.target.value)} />
            </label>
          </div>
          {transferHint(amount, bank.balance) === "funds" ? <p className="mt-1 text-xs text-danger">{tx({ ru: "Недостаточно средств", en: "Insufficient funds", kk: "Қаражат жеткіліксіз" })}</p> : transferHint(amount, bank.balance) === "empty" ? <p className="mt-1 text-xs text-danger">{tx({ ru: "Введите сумму", en: "Enter an amount", kk: "Соманы енгізіңіз" })}</p> : null}
          <button type="button" className="press mt-3 h-10 rounded-xl bg-accent px-3 text-sm font-medium text-accent-fg disabled:opacity-40" disabled={busy || !picked || transferHint(amount, bank.balance) !== "ok"} onClick={() => void send()}>
            {tx({ ru: "Перевести", en: "Transfer", kk: "Аудару" })}
          </button>
        </section>
      ) : null}

      {desk === "loan" ? (
        <section className="vv-bank-panel">
          <h3 className="text-sm font-medium">{tx({ ru: "Кредит", en: "Loan", kk: "Несие" })}</h3>
          <p className="mt-1 text-[13px] text-muted">{tx({ ru: "500, 1000 или 2000 на 7 дней. Частями или целиком.", en: "Borrow 500, 1000 or 2000 for 7 days. Repay in parts or in full.", kk: "500, 1000 немесе 2000 вубльді 7 күнге алыңыз. Бөліп немесе толық қайтарыңыз." })}</p>
          {bank.loan ? (
            <div className="mt-3">
              <p className="font-serif text-3xl tabular-nums">{bank.loan.left}</p>
              <p className="mt-1 text-xs text-muted">
                {tx({ ru: `Осталось из ${bank.loan.principal}. Срок до ${when(bank.loan.dueAt, locale)}.`, en: `Remaining out of ${bank.loan.principal}. Due ${when(bank.loan.dueAt, locale)}.`, kk: `${bank.loan.principal} вубльден қалғаны. Мерзімі: ${when(bank.loan.dueAt, locale)}.` })}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <input
                  className="field tabular-nums"
                  inputMode="numeric"
                  value={payback}
                  placeholder={tx({ ru: "Часть", en: "Partial amount", kk: "Ішінара сома" })}
                  onChange={(event) => setPayback(event.target.value.slice(0, 12))}
                />
                <button type="button" disabled={busy || repayHint(payback, bank.balance, bank.loan.left) !== "ok"} className="press h-11 shrink-0 rounded-xl border border-line px-3 text-sm disabled:opacity-40" onClick={() => void repayPart()}>
                  {tx({ ru: "Вернуть часть", en: "Repay part", kk: "Бір бөлігін қайтару" })}
                </button>
              </div>
              {repayHint(payback, bank.balance, bank.loan.left) === "funds" ? <p className="mt-1 text-xs text-danger">{tx({ ru: "Недостаточно средств", en: "Insufficient funds", kk: "Қаражат жеткіліксіз" })}</p> : repayHint(payback, bank.balance, bank.loan.left) === "debt" ? <p className="mt-1 text-xs text-danger">{tx({ ru: "Сумма больше остатка", en: "Amount exceeds the remaining balance", kk: "Сома қалған қарыздан көп" })}</p> : repayHint(payback, bank.balance, bank.loan.left) === "empty" ? <p className="mt-1 text-xs text-danger">{tx({ ru: "Введите сумму", en: "Enter an amount", kk: "Соманы енгізіңіз" })}</p> : null}
              <button type="button" disabled={busy} className="press mt-2 h-10 w-full rounded-xl bg-accent text-sm font-medium text-accent-fg disabled:opacity-40" onClick={() => void repayAllMinus()}>
                {tx({ ru: "Списать целиком", en: "Pay in full", kk: "Толық өтеу" })}
              </button>
            </div>
          ) : (
            <div className="mt-3 flex flex-wrap gap-2">
              {[500, 1000, 2000].map((amount) => (
                <button key={amount} type="button" disabled={busy || bank.balance < 0} className="press h-10 rounded-xl border border-line px-3 text-sm disabled:opacity-40" onClick={() => void borrow(amount)}>
                  {amount}
                </button>
              ))}
            </div>
          )}
        </section>
      ) : null}

      <CryptoDesk onTopup={() => setTopupOpen(true)} />

      <section className="vv-bank-panel">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-medium">{tx({ ru: "Приглашения", en: "Invitations", kk: "Шақырулар" })}</h3>
            <p className="mt-1 text-[13px] text-muted">{tx({ ru: "1000 вублей вам за каждого нового участника по ссылке.", en: "Earn 1000 Vubles for every new member who signs up using your link.", kk: "Сілтемеңізбен тіркелген әр жаңа қатысушы үшін 1000 вубль аласыз." })}</p>
          </div>
          <button type="button" className="press inline-flex h-10 shrink-0 items-center gap-2 rounded-xl border border-line px-3 text-sm" onClick={() => void copyLink()}>
            <Link2 className="size-3.5" />
            {tx({ ru: "Ссылка", en: "Link", kk: "Сілтеме" })}
          </button>
        </div>
        {origin && bank.referralCode ? (
          <p className="mt-2 truncate rounded-xl bg-elev px-3 py-2 text-xs text-muted">{`${origin}/r/${bank.referralCode}`}</p>
        ) : null}
        {bank.invited.length === 0 ? (
          <p className="mt-2 text-xs text-faint">{tx({ ru: "Пока никого. Новый человек должен зайти по ссылке и создать аккаунт.", en: "No referrals yet. A new member must follow your link and create an account.", kk: "Әзірге ешкім жоқ. Жаңа қатысушы сілтемеңізге өтіп, аккаунт ашуы керек." })}</p>
        ) : (
          <ul className="mt-2">
            {bank.invited.map((person) => (
              <li key={person.id} className="flex items-center gap-2 border-t border-line py-2 first:border-t-0">
                <PersonFace name={person.name} image={person.image} size={28} userId={person.id} />
                <span className="min-w-0 flex-1 truncate text-sm">{person.name}</span>
                <span className="shrink-0 text-xs text-faint">{when(person.createdAt, locale)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="vv-bank-panel">
        <div className="flex items-center justify-between gap-2 px-1">
          <h3 className="text-sm font-medium">{tx({ ru: "Операции", en: "Activity", kk: "Операциялар" })}</h3>
          <div className="flex gap-1">
            <button type="button" className={span === 5 ? "press h-8 rounded-xl bg-subtle px-2.5 text-xs" : "press h-8 rounded-xl px-2.5 text-xs text-muted"} onClick={() => setSpan(5)}>
              {tx({ ru: "5 дней", en: "5 days", kk: "5 күн" })}
            </button>
            <button type="button" className={span === 30 ? "press h-8 rounded-xl bg-subtle px-2.5 text-xs" : "press h-8 rounded-xl px-2.5 text-xs text-muted"} onClick={() => setSpan(30)}>
              {tx({ ru: "30 дней", en: "30 days", kk: "30 күн" })}
            </button>
          </div>
        </div>
        {bank.history.length === 0 ? (
          <p className="mt-2 px-1 text-xs text-faint">{tx({ ru: "За этот срок переводов нет.", en: "No transfers in this window.", kk: "Осы мерзімде аударым жоқ." })}</p>
        ) : (
          <ul className="mt-2 overflow-hidden rounded-xl border border-line bg-bg">
            {bank.history.map((row) => (
              <li key={row.id} className="flex items-center gap-3 border-b border-line px-3 py-3 last:border-b-0">
                <span className="grid size-9 shrink-0 place-items-center rounded-full bg-subtle text-muted" aria-hidden="true">
                  {row.direction === "in" ? <ArrowDownLeft className="size-4" /> : <ArrowUpRight className="size-4" />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm">
                    {row.note === "Прилавок"
                      ? tx({ ru: "Прилавок", en: "Shop", kk: "Дүкен" })
                      : row.note === "Premium"
                        ? "Premium"
                        : row.note === "VPN"
                          ? "Connect"
                          : row.note === "Кредит"
                            ? tx({ ru: "Кредит", en: "Loan", kk: "Несие" })
                            : row.note === "Возврат кредита"
                              ? tx({ ru: "Возврат кредита", en: "Loan repayment", kk: "Несиені өтеу" })
                              : row.note === "Кредит в минус"
                                ? tx({ ru: "Кредит в минус", en: "Loan overdraft", kk: "Теріс баланстағы несие" })
                                : row.note === "Достижение"
                                  ? tx({ ru: "Достижение", en: "Achievement", kk: "Жетістік" })
                                  : row.note === "Змейка"
                                    ? tx({ ru: "Змейка", en: "Snake", kk: "Жылан" })
                                    : row.note === "Сапёр"
                                      ? tx({ ru: "Сапёр", en: "Minesweeper", kk: "Минатазалағыш" })
                                      : row.note === "Мегадиск"
                                        ? tx({ ru: "Мегадиск", en: "Megadisk", kk: "Мегадиск" })
                                      : row.direction === "in"
                                  ? tx({ ru: `От ${row.name}`, en: `From ${row.name}`, kk: `${row.name} жіберді` })
                                  : tx({ ru: `Для ${row.name}`, en: `To ${row.name}`, kk: `${row.name} алушысына` })}
                  </p>
                  <p className="truncate text-xs text-faint">{row.note || when(row.createdAt, locale)}</p>
                </div>
                <p className={row.direction === "in" ? "shrink-0 font-serif text-lg tabular-nums" : "shrink-0 font-serif text-lg text-muted tabular-nums"}>
                  {row.direction === "in" ? "+" : "−"}
                  {row.amount}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
      </div>
      </div>
      </div>
    </div>
  );
}

function RoundButton({
  label,
  pressed,
  onClick,
  children,
}: {
  label: string;
  pressed?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button type="button" className="press flex w-16 flex-col items-center gap-2 text-xs text-muted" aria-pressed={pressed} onClick={onClick}>
      <span className={pressed ? "grid size-12 place-items-center rounded-full bg-accent text-accent-fg" : "grid size-12 place-items-center rounded-full border border-line bg-elev text-fg"}>
        {children}
      </span>
      {label}
    </button>
  );
}
