import { SectionUnavailable } from "@/components/yaronetic/section-unavailable";
import { useEffect, useRef, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, Banknote, Copy, Link2, Plus } from "lucide-react";
import { toast } from "sonner";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { PageLoader } from "@/components/yaronetic/page-loader";
import { PersonFace } from "@/components/yaronetic/person-face";
import { CryptoDesk } from "@/components/yaronetic/crypto-desk";
import { TopupSheet } from "@/components/yaronetic/topup-sheet";
import { BankCoin } from "@/components/yaronetic/bank-coin";
import { VubleIcon } from "@/components/yaronetic/vuble-coin";
import { PromoEntry } from "@/components/yaronetic/promo-entry";
import "./bank.css";
import { fmtRubApprox } from "@/lib/pay/format";
import { txNow, useTx } from "@/lib/lang";
import { searchBankPeople, findCardOwner, getBank, repayLoan, settleLoan, takeLoan, transferWoobli, type BankPerson, type BankSnapshot } from "@/lib/social/bank";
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

/** These words already stand in the line above; under them goes the time. */
const OWN_NOTES = new Set(["Прилавок", "Premium", "VPN", "Взято в долг", "Возврат долга", "Долг списан", "Достижение", "Змейка", "Сапёр", "Мегадиск"]);
function when(value: string | number, locale: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

function grouped(pan: string) {
  return pan.replace(/(\d{4})(?=\d)/g, "$1 ");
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
  const [topupOpen, setTopupOpen] = useState(false);
  const [history, setHistory] = useState<{ id: string; status: string; rub: number; vubliTotal: number; createdAt: string }[]>([]);

  async function load(next = span) {
    const row = await getBank({ data: { days: next } });
    setBank(row);
    setError(null);
    return row;
  }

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
        if (!cancelled) setError(err instanceof Error ? err.message : txNow({ ru: "Кошелёк сейчас недоступен", en: "The wallet is unavailable", kk: "Әмиян қазір қолжетімсіз" }));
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
    if (digits.length !== 8 && digits.length !== 16) {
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
    if (transferHint(amount, bank.free) !== "ok") return;
    const sum = wholeVubles(amount.trim());
    if (sum == null) return;
    lock.current = true;
    if (!window.confirm(tx({ ru: `Перевести ${sum} вублей для ${picked.name}?`, en: `Send ${sum} Vubli to ${picked.name}?`, kk: `${picked.name} алушысына ${sum} вубль аудару керек пе?` }))) {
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
    if (!window.confirm(tx({ ru: `Взять ${amount} вублей на 7 дней? Сумму нужно вернуть. Если срок выйдет, она спишется целиком, даже в минус.`, en: `Borrow ${amount} Vubli for 7 days? The amount must be repaid. If overdue, the full amount will be charged to the card, even if the balance goes negative.`, kk: `${amount} вубльді 7 күнге қарызға алу керек пе? Соманы қайтару қажет. Мерзімі өтсе, баланс теріс болса да, сома картадан толық шегеріледі.` }))) {
      lock.current = false;
      return;
    }
    setBusy(true);
    try {
      await takeLoan({ data: { amount } });
      await load(span);
      setDesk("loan");
      toast(tx({ ru: "Вубли в кошельке. Верните их за 7 дней.", en: "Vubli are in your wallet. Return them within 7 days.", kk: "Вубль әмиянда. Оны 7 күн ішінде қайтарыңыз." }));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : tx({ ru: "Не получилось взять в долг", en: "Could not borrow", kk: "Қарыз алынбады" }));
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
      toast(tx({ ru: "Часть долга возвращена", en: "Part of the debt is returned", kk: "Қарыздың бір бөлігі қайтарылды" }));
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
    if (!window.confirm(tx({ ru: `Списать ${bank.loan.left} вублей целиком? Если вублей не хватит, баланс уйдёт в минус.`, en: `Charge the full ${bank.loan.left} Vubli to the card? If funds are insufficient, the balance will go negative.`, kk: `Картадан ${bank.loan.left} вубльді толық шегеру керек пе? Қаражат жетпесе, баланс теріс болады.` }))) {
      lock.current = false;
      return;
    }
    setBusy(true);
    try {
      await settleLoan();
      await load(span);
      setPayback("");
      toast(tx({ ru: "Долг возвращён", en: "Debt returned", kk: "Қарыз толық өтелді" }));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : tx({ ru: "Списание не прошло", en: "Charge failed", kk: "Сома шегерілмеді" }));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  async function copyPan() {
    if (!bank) return;
    try {
      await navigator.clipboard.writeText(grouped(bank.card.pan));
      toast(tx({ ru: "Номер скопирован", en: "Number copied", kk: "Нөмір көшірілді" }));
    } catch {
      toast.error(tx({ ru: "Не удалось скопировать", en: "Could not copy", kk: "Көшіру мүмкін болмады" }));
    }
  }

  if (error && isNetworkError(error)) return <SectionUnavailable retry={() => void load().catch((err) => setError(err instanceof Error ? err.message : tx({ ru: "Кошелёк сейчас недоступен", en: "The wallet is unavailable", kk: "Әмиян қазір қолжетімсіз" })))} />;
  if (error) {
    return (
      <div className="p-4">
        <p className="text-sm text-danger">{loadError(error, tx({ ru: "Кошелёк сейчас недоступен", en: "The wallet is unavailable", kk: "Әмиян қазір қолжетімсіз" }))}</p>
        <button type="button" className="press mt-3 h-10 rounded-xl border border-line px-3 text-sm" onClick={() => void load().catch((err) => setError(err instanceof Error ? err.message : tx({ ru: "Кошелёк сейчас недоступен", en: "The wallet is unavailable", kk: "Әмиян қазір қолжетімсіз" })))}>
          {tx({ ru: "Повторить", en: "Retry", kk: "Қайталау" })}
        </button>
      </div>
    );
  }

  if (!bank) return <PageLoader />;

  return (
    <div className="vv-bank-page h-full overflow-y-auto px-3 py-4 lg:px-6 lg:py-6">
      <div className="mx-auto grid w-full max-w-6xl gap-4">
      <div className="flex min-w-0 flex-col gap-4 lg:grid lg:grid-cols-2 lg:items-start lg:gap-x-6">
      <section className="vv-bank-hero lg:col-span-2">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
          <div className="min-w-0">
            <h2 className="text-sm text-muted">
              {tx({ ru: "Баланс", en: "Balance", kk: "Баланс" })}
            </h2>
            <p className="vv-bank-balance mt-2 font-serif leading-none tracking-tight tabular-nums">{bank.balance.toLocaleString(locale)}</p>
            <p className="mt-2 text-sm text-muted">{fmtRubApprox(bank.balance)}</p>
          </div>
          <BankCoin paused={topupOpen || (search.place === "bank" && Boolean(search.topup))} />
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button type="button" className="press inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-accent px-4 text-sm font-semibold text-accent-fg" onClick={() => setTopupOpen(true)}>
            <Plus className="size-4 shrink-0" aria-hidden="true" />
            {tx({ ru: "Пополнить", en: "Top up", kk: "Толтыру" })}
          </button>
          <button type="button" aria-pressed={desk === "pay"} className="press inline-flex min-h-11 items-center gap-2 rounded-xl border border-line-strong px-4 text-sm font-medium aria-pressed:border-accent aria-pressed:bg-accent/12" onClick={() => setDesk((value) => (value === "pay" ? null : "pay"))}>
            <ArrowUpRight className="size-4 shrink-0" aria-hidden="true" />{tx({ ru: "Перевести", en: "Send", kk: "Аудару" })}
          </button>
          <button type="button" aria-pressed={desk === "loan"} className="press inline-flex min-h-11 items-center gap-2 rounded-xl border border-line-strong px-4 text-sm font-medium aria-pressed:border-accent aria-pressed:bg-accent/12" onClick={() => setDesk((value) => (value === "loan" ? null : "loan"))}>
            <Banknote className="size-4 shrink-0" aria-hidden="true" />{tx({ ru: "В долг", en: "Borrow", kk: "Қарызға" })}
          </button>
          <button type="button" className="press inline-flex min-h-11 items-center gap-2 rounded-xl px-2 text-sm text-muted tabular-nums" aria-label={`${tx({ ru: "Скопировать номер кошелька", en: "Copy the wallet number", kk: "Әмиян нөмірін көшіру" })} ${grouped(bank.card.pan)}`} onClick={() => void copyPan()}>
            № {grouped(bank.card.pan)}<Copy className="size-4 shrink-0" aria-hidden="true" />
          </button>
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
                    toast(result.status === "opened" ? tx({ ru: "Кошелёк открыт", en: "Wallet opened", kk: "Әмиян ашылды" }) : result.status === "granted" ? tx({ ru: "100 вублей в кошельке", en: "100 Vubli added to your wallet", kk: "Әмиянға 100 вубль қосылды" }) : tx({ ru: "Дневные 100 уже забраны", en: "You already claimed today's 100", kk: "Бүгінгі 100 вубльді алып қойдыңыз" }));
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


      <div className="flex min-w-0 flex-col gap-4">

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
                {tx({ ru: "По номеру", en: "By number", kk: "Нөмір арқылы" })}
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
              {tx({ ru: "Номер кошелька", en: "Wallet number", kk: "Әмиян нөмірі" })}
              <input
                className="field mt-1 font-mono tabular-nums tracking-wide"
                inputMode="numeric"
                value={pan.replace(/\D/g, "").replace(/(\d{4})(?=\d)/g, "$1 ").trim()}
                placeholder="0000 0000"
                onChange={(event) => setPan(event.target.value.replace(/\D/g, "").slice(0, 16))}
              />
            </label>
          )}
          {picked ? (
            <p className="mt-2 flex items-center gap-2 text-sm">
              <PersonFace name={picked.name} image={picked.image} size={24} userId={picked.id} />
              {tx({ ru: "Получатель", en: "Recipient", kk: "Алушы" })}: {picked.name}{picked.handle ? ` (@${picked.handle})` : ""}
            </p>
          ) : rail === "card" && [8, 16].includes(pan.replace(/\D/g, "").length) ? (
            <p className="mt-2 text-xs text-faint">{tx({ ru: "Такого кошелька нет", en: "Wallet not found", kk: "Әмиян табылмады" })}</p>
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
          {transferHint(amount, bank.free) === "funds" ? <p className="mt-1 text-xs text-danger">{bank.free < bank.balance && transferHint(amount, bank.balance) === "ok" ? tx({ ru: `Без долга можно перевести до ${bank.free}`, en: `Without the debt you can send up to ${bank.free}`, kk: `Қарызсыз ${bank.free} дейін аударуға болады` }) : tx({ ru: "Недостаточно средств", en: "Insufficient funds", kk: "Қаражат жеткіліксіз" })}</p> : transferHint(amount, bank.free) === "empty" ? <p className="mt-1 text-xs text-danger">{tx({ ru: "Введите сумму", en: "Enter an amount", kk: "Соманы енгізіңіз" })}</p> : null}
          <button type="button" className="press mt-3 h-10 rounded-xl bg-accent px-3 text-sm font-medium text-accent-fg disabled:opacity-40" disabled={busy || !picked || transferHint(amount, bank.free) !== "ok"} onClick={() => void send()}>
            {tx({ ru: "Перевести", en: "Transfer", kk: "Аудару" })}
          </button>
        </section>
      ) : null}

      {desk === "loan" ? (
        <section className="vv-bank-panel">
          <h3 className="text-sm font-medium">{tx({ ru: "Взять в долг", en: "Borrow", kk: "Қарызға алу" })}</h3>
          <p className="mt-1 text-[13px] text-muted">{tx({ ru: "500, 1000 или 2000 на 7 дней, без процентов. Тратить их можно на себя в Магазине, другим они не переводятся.", en: "500, 1000 or 2000 for 7 days, no interest. Spend them on yourself in the Shop; they cannot be sent to others.", kk: "500, 1000 немесе 2000 вубль 7 күнге, пайызсыз. Оны Дүкенде өзіңізге жұмсаңыз, басқаға аударылмайды." })}</p>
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
                          : row.note === "Взято в долг"
                            ? tx({ ru: "Взято в долг", en: "Borrowed", kk: "Қарызға алынды" })
                            : row.note === "Возврат долга"
                              ? tx({ ru: "Возврат долга", en: "Debt returned", kk: "Қарыз қайтарылды" })
                              : row.note === "Долг списан"
                                ? tx({ ru: "Долг списан", en: "Debt charged", kk: "Қарыз шегерілді" })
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
                  <p className="truncate text-xs text-faint">{[OWN_NOTES.has(row.note) ? "" : row.note, when(row.createdAt, locale)].filter(Boolean).join(", ")}</p>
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

      {history.length ? (
        <section className="vv-bank-panel">
          <p className="text-sm font-medium">{tx({ ru: "История пополнений", en: "Top-up history", kk: "Толықтыру тарихы" })}</p>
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

      </div>
      <div className="flex min-w-0 flex-col gap-4">
      <CryptoDesk />

      <PromoEntry />

      <button type="button" className="press vv-bank-panel flex w-full items-center gap-3 text-left" onClick={() => void navigate({ to: "/", search: (prev) => ({ ...prev, place: "chat" }) })}>
        <Link2 className="size-5 shrink-0 text-accent" aria-hidden="true" />
        <span className="min-w-0 flex-1"><span className="block text-sm font-medium">{tx({ ru: "Пригласить друзей", en: "Invite friends", kk: "Достарды шақыру" })}</span><span className="block text-xs text-muted">{tx({ ru: `Ваш код ${bank.referralCode}, ссылка и список в Чатах`, en: `Your code ${bank.referralCode}, the link and the list are in Chats`, kk: `Кодыңыз ${bank.referralCode}, сілтеме мен тізім енді Чаттарда` })}</span></span>
      </button>

      </div>
      </div>
      </div>
    </div>
  );
}
