import { useEffect, useMemo, useState } from "react";
import { ArrowDownUp, ChevronLeft, Minus, TrendingDown, TrendingUp } from "lucide-react";
import { FriendlyErrorText } from "@/components/yaronetic/section-unavailable";
import { PageLoader } from "@/components/yaronetic/page-loader";
import { RateChart, Spark } from "@/components/yaronetic/rate-chart";
import { TopupSheet } from "@/components/yaronetic/topup-sheet";
import { VubleIcon } from "@/components/yaronetic/vuble-coin";
import { change, cross, DESK_CODES, isDeskCode, series, type DeskCode, type FxDesk } from "@/lib/fx/desk";
import { loadFxDesk } from "@/lib/fx/service";
import { FLOAT_MAX } from "@/lib/pay/vubli-float";
import type { VubliRate } from "@/lib/pay/vubli-float.server";
import { getVubliRate } from "@/lib/pay/vubli-rate.fn";
import { useLang, useTx } from "@/lib/lang";
import { uiLocale } from "@/lib/ui-format";
import { cn } from "@/lib/utils";

const PAIR_KEY = "vvvion.fxPair";
const NAMES: Record<DeskCode, { ru: string; en: string; kk: string }> = {
  USD: { ru: "Доллар США", en: "US dollar", kk: "АҚШ доллары" },
  EUR: { ru: "Евро", en: "Euro", kk: "Еуро" },
  RUB: { ru: "Российский рубль", en: "Russian ruble", kk: "Ресей рублі" },
  KZT: { ru: "Тенге", en: "Tenge", kk: "Теңге" },
  UZS: { ru: "Узбекский сум", en: "Uzbek som", kk: "Өзбек сомы" },
  KGS: { ru: "Киргизский сом", en: "Kyrgyz som", kk: "Қырғыз сомы" },
  BYN: { ru: "Белорусский рубль", en: "Belarusian ruble", kk: "Беларусь рублі" },
  CNY: { ru: "Юань", en: "Yuan", kk: "Юань" },
  GBP: { ru: "Фунт", en: "Pound sterling", kk: "Фунт" },
  TRY: { ru: "Турецкая лира", en: "Turkish lira", kk: "Түрік лирасы" },
  AED: { ru: "Дирхам ОАЭ", en: "UAE dirham", kk: "БАӘ дирхамы" },
  GEL: { ru: "Лари", en: "Georgian lari", kk: "Лари" },
};
const SIGNS: Record<DeskCode, string> = { USD: "$", EUR: "€", RUB: "₽", KZT: "₸", UZS: "сўм", KGS: "с", BYN: "Br", CNY: "¥", GBP: "£", TRY: "₺", AED: "د.إ", GEL: "₾" };

function money(value: number, locale: string) {
  const size = Math.abs(value);
  return value.toLocaleString(locale, { maximumFractionDigits: size >= 1000 ? 0 : size >= 1 ? 2 : size >= 0.01 ? 4 : 6, minimumFractionDigits: size >= 1 && size < 1000 ? 2 : 0 });
}

function Change({ value, note }: { value: number | null; note?: string }) {
  const locale = uiLocale(useLang());
  if (value === null) return <span className="rt-change">—</span>;
  const flat = Math.abs(value) < 0.005;
  const Icon = flat ? Minus : value > 0 ? TrendingUp : TrendingDown;
  return <span className="rt-change" data-up={flat ? undefined : value > 0}><Icon className="size-3.5" aria-hidden />{value > 0 && !flat ? "+" : ""}{value.toLocaleString(locale, { maximumFractionDigits: 2 })}%{note ? <span className="font-normal text-muted">&nbsp;{note}</span> : null}</span>;
}

function VubliCard({ rate, onTopup }: { rate: VubliRate; onTopup: () => void }) {
  const tx = useTx();
  const locale = uiLocale(useLang());
  // Shown as the price of a Vubli, so growth reads as growth.
  const price = (x1000: number) => (10_000 / x1000 - 1) * 100;
  const swing = price(rate.perRubX1000);
  const day = rate.history.at(-25);
  const moved = day ? (day.perRubX1000 / rate.perRubX1000 - 1) * 100 : null;
  const perRub = (value: number) => value.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const place = Math.min(96, Math.max(4, 50 + (swing / (FLOAT_MAX * 100)) * 46));
  return (
    <section className="rounded-3xl border border-line bg-elev p-4" aria-label={tx({ ru: "Курс вубля", en: "Vubli rate", kk: "Вубль бағамы" })}>
      <div className="flex items-start gap-3">
        <span className="rt-coin"><VubleIcon className="size-5" /></span>
        <div className="min-w-0 flex-1">
          <h4 className="text-sm text-muted">{tx({ ru: "Курс вубля", en: "Vubli rate", kk: "Вубль бағамы" })}</h4>
          <p className="font-serif text-2xl leading-tight tracking-tight tabular-nums">1 ₽ = {perRub(rate.perRubX1000 / 1000)} <span className="text-base">{tx({ ru: "вуб", en: "vub", kk: "вуб" })}</span></p>
          <Change value={moved} note={tx({ ru: "вубль за сутки", en: "Vubli over 24 h", kk: "вубль тәулікте" })} />
        </div>
        <button type="button" className="press min-h-11 shrink-0 rounded-xl bg-accent px-4 text-sm font-semibold text-accent-fg" onClick={onTopup}>{tx({ ru: "Пополнить", en: "Top up", kk: "Толықтыру" })}</button>
      </div>
      <RateChart label={tx({ ru: "Вублей за рубль, 7 дней", en: "Vubli per ruble, 7 days", kk: "Рубльге вубль, 7 күн" })}
        points={rate.history.map((point) => ({ at: point.at, value: point.perRubX1000 / 1000 }))} format={perRub}
        when={(at) => new Date(at).toLocaleString(locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} />
      <div className="mt-4">
        <div className="rt-scale" role="img" aria-label={tx({ ru: `Отклонение ${swing.toFixed(1)}% от обычной цены`, en: `${swing.toFixed(1)}% from the usual price`, kk: `Әдеттегі бағадан ауытқу ${swing.toFixed(1)}%` })}><i style={{ insetInlineStart: `${place}%` }} /></div>
        <div className="mt-2 flex justify-between text-xs text-muted">
          <span>{tx({ ru: "дешевле", en: "cheaper", kk: "арзан" })}</span>
          <span>{tx({ ru: "обычно 10 вуб", en: "usually 10 vub", kk: "әдетте 10 вуб" })}</span>
          <span>{tx({ ru: "дороже", en: "dearer", kk: "қымбат" })}</span>
        </div>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
        <div className="rounded-2xl bg-subtle p-3"><dt className="text-muted">{tx({ ru: "Потрачено за 24 часа", en: "Spent in 24 hours", kk: "24 сағатта жұмсалды" })}</dt><dd className="mt-0.5 text-base font-semibold tabular-nums">{rate.spent24h.toLocaleString(locale)}</dd></div>
        <div className="rounded-2xl bg-subtle p-3"><dt className="text-muted">{tx({ ru: "Обычно за сутки", en: "Usual day", kk: "Әдеттегі тәулік" })}</dt><dd className="mt-0.5 text-base font-semibold tabular-nums">{rate.usual24h.toLocaleString(locale)}</dd></div>
      </dl>
      <p className="mt-3 text-xs leading-relaxed text-muted">{tx({
        ru: "Чем больше вублей тратят в VVVion, тем дороже вубль. Курс считается каждый час и отходит от 10 вублей за рубль не больше чем на 5,5%.",
        en: "The more Vubli people spend in VVVion, the dearer a Vubli gets. The rate is counted every hour and stays within 5.5% of 10 Vubli per ruble.",
        kk: "VVVion-да вубль көп жұмсалған сайын, ол қымбаттайды. Бағам сағат сайын есептеледі және рубльге 10 вубльден 5,5%-дан артық ауытқымайды.",
      })}</p>
    </section>
  );
}

export function RatesDesk({ onBack }: { onBack: () => void }) {
  const tx = useTx();
  const locale = uiLocale(useLang());
  const [from, setFrom] = useState<DeskCode>("USD");
  const [to, setTo] = useState<DeskCode>("KZT");
  const [amount, setAmount] = useState("1");
  const [span, setSpan] = useState<7 | 30>(30);
  const [desk, setDesk] = useState<FxDesk | null>(null);
  const [vubli, setVubli] = useState<VubliRate | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [topup, setTopup] = useState(false);

  useEffect(() => {
    try {
      const [a, b] = (localStorage.getItem(PAIR_KEY) ?? "").split("-");
      if (isDeskCode(a) && isDeskCode(b) && a !== b) { setFrom(a); setTo(b); }
    } catch { /* private mode */ }
  }, []);
  useEffect(() => {
    let gone = false;
    setError(null);
    void loadFxDesk().then((next) => { if (!gone) setDesk(next); }, (err: unknown) => { if (!gone) setError(err instanceof Error ? err.message : "error"); });
    return () => { gone = true; };
  }, [tick]);
  useEffect(() => {
    let gone = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = () => void getVubliRate().then((next) => {
      if (gone) return;
      setVubli(next);
      timer = setTimeout(load, Math.max(30_000, Date.parse(next.nextAt) - Date.now() + 5_000));
    }, () => undefined);
    load();
    return () => { gone = true; clearTimeout(timer); };
  }, []);

  function choose(a: DeskCode, b: DeskCode) {
    // Picking the same currency twice means swapping the pair.
    const next: [DeskCode, DeskCode] = a === b ? [to, from] : [a, b];
    setFrom(next[0]);
    setTo(next[1]);
    try { localStorage.setItem(PAIR_KEY, next.join("-")); } catch { /* private mode */ }
  }

  const typed = Number(amount.trim().replace(",", ".") || "1");
  const count = Number.isFinite(typed) && typed >= 0 && typed <= 1e12 ? typed : null;
  const today = desk?.days.at(-1);
  const unit = cross(today?.rates, from, to);
  const points = useMemo(() => desk ? series(desk, from, to, span) : [], [desk, from, to, span]);
  const label = (code: DeskCode) => tx(NAMES[code]);
  const day = (at: number) => new Date(at).toLocaleDateString(locale, { day: "numeric", month: "short", timeZone: "UTC" });

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 px-3 pt-3">
        <button type="button" className="press inline-flex min-h-11 items-center gap-1 rounded-xl px-2 text-sm text-muted" onClick={onBack}>
          <ChevronLeft className="size-4" />{tx({ ru: "Сервисы", en: "Services", kk: "Сервистер" })}
        </button>
        <h3 className="font-serif text-xl tracking-tight">{tx({ ru: "Курсы валют", en: "Exchange rates", kk: "Валюта бағамы" })}</h3>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        <div className="mx-auto grid max-w-5xl gap-3 lg:grid-cols-2 lg:items-start">
          <div className="grid gap-3">
            {error && !desk ? (
              <div className="rounded-3xl border border-line bg-elev p-4">
                <p className="text-sm text-danger"><FriendlyErrorText error={error} /></p>
                <button type="button" className="press mt-3 min-h-11 rounded-xl border border-line px-3 text-sm" onClick={() => setTick((value) => value + 1)}>{tx({ ru: "Повторить", en: "Try again", kk: "Қайталау" })}</button>
              </div>
            ) : !desk ? <PageLoader fill /> : (
              <section className="rounded-3xl border border-line bg-elev p-4" aria-label={tx({ ru: "Конвертер", en: "Converter", kk: "Айырбастау" })}>
                <div className="flex items-center gap-2">
                  <input className="field min-w-0 flex-1 text-lg font-semibold tabular-nums" inputMode="decimal" maxLength={14} value={amount} aria-label={tx({ ru: "Сумма", en: "Amount", kk: "Сома" })}
                    onFocus={(event) => event.target.select()} onChange={(event) => setAmount(event.target.value.replace(/[^\d.,]/g, ""))} />
                  <select className="rt-select" value={from} aria-label={tx({ ru: "Из валюты", en: "From", kk: "Валютадан" })} onChange={(event) => choose(event.target.value as DeskCode, to)}>
                    {DESK_CODES.map((code) => <option key={code} value={code}>{code} · {label(code)}</option>)}
                  </select>
                </div>
                <div className="my-2 flex items-center gap-2">
                  <p className="min-w-0 flex-1 truncate px-3 font-serif text-3xl tracking-tight tabular-nums" aria-live="polite">{unit && count !== null ? money(count * unit, locale) : "—"}</p>
                  <button type="button" className="press grid size-11 shrink-0 place-items-center rounded-xl border border-line text-accent" aria-label={tx({ ru: "Поменять местами", en: "Swap", kk: "Орнын ауыстыру" })} onClick={() => choose(to, from)}><ArrowDownUp className="size-4" /></button>
                  <select className="rt-select" value={to} aria-label={tx({ ru: "В валюту", en: "To", kk: "Валютаға" })} onChange={(event) => choose(from, event.target.value as DeskCode)}>
                    {DESK_CODES.map((code) => <option key={code} value={code}>{code} · {label(code)}</option>)}
                  </select>
                </div>
                <div className="mt-3 flex items-center justify-between gap-2 border-t border-line pt-3">
                  <div>
                    <p className="text-sm font-medium tabular-nums">1 {from} = {unit ? money(unit, locale) : "—"} {to}</p>
                    <Change value={points.length > 1 ? (points.at(-1)!.value / points[0]!.value - 1) * 100 : null} note={tx(span === 7 ? { ru: "за 7 дней", en: "in 7 days", kk: "7 күнде" } : { ru: "за 30 дней", en: "in 30 days", kk: "30 күнде" })} />
                  </div>
                  <div className="flex rounded-xl bg-subtle p-0.5" role="group" aria-label={tx({ ru: "Период", en: "Period", kk: "Кезең" })}>
                    {([7, 30] as const).map((value) => <button key={value} type="button" aria-pressed={span === value} className={cn("press min-h-10 rounded-[.6rem] px-3 text-sm", span === value ? "bg-elev font-medium text-fg" : "text-muted")} onClick={() => setSpan(value)}>{value} {tx({ ru: "дн", en: "d", kk: "күн" })}</button>)}
                  </div>
                </div>
                <RateChart points={points} label={`${from} → ${to}`} format={(value) => money(value, locale)} when={day} />
                {today ? <p className="mt-2 text-xs text-muted">{tx({ ru: `Рыночный курс на ${day(Date.parse(today.day))}. В банке и обменнике будет другой.`, en: `Market rate for ${day(Date.parse(today.day))}. Banks and exchanges differ.`, kk: `${day(Date.parse(today.day))} нарықтық бағамы. Банк пен айырбаста басқа болады.` })}</p> : null}
              </section>
            )}
            {vubli ? <VubliCard rate={vubli} onTopup={() => setTopup(true)} /> : null}
          </div>
          {desk ? (
            <section className="rounded-3xl border border-line bg-elev p-2">
              <h4 className="px-2 pt-2 pb-1 text-sm text-muted">{tx({ ru: `Сколько ${to} стоит единица валюты`, en: `Price of one unit in ${to}`, kk: `Валюта бірлігінің ${to} бағасы` })}</h4>
              <ul>
                {DESK_CODES.filter((code) => code !== to).map((code) => {
                  const value = cross(today?.rates, code, to);
                  return value ? (
                    <li key={code} className="border-t border-line first:border-t-0">
                      <button type="button" aria-pressed={code === from} className={cn("press flex min-h-16 w-full items-center gap-3 rounded-2xl px-2 text-left", code === from && "bg-accent/10")} onClick={() => choose(code, to)}>
                        <span className="rt-coin" aria-hidden="true">{SIGNS[code]}</span>
                        <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{label(code)}</span><span className="text-xs text-muted">{code}</span></span>
                        <Spark points={series(desk, code, to, 30)} />
                        <span className="w-24 shrink-0 text-right"><span className="block text-sm font-semibold tabular-nums">{money(value, locale)}</span><Change value={change(desk, code, to, 1)} /></span>
                      </button>
                    </li>
                  ) : null;
                })}
              </ul>
              <p className="px-2 pt-1 pb-2 text-xs text-muted">{tx({ ru: "Процент — изменение за день, линия — за 30 дней.", en: "The percentage is a one-day change, the line covers 30 days.", kk: "Пайыз — бір күндік өзгеріс, сызық — 30 күн." })}</p>
            </section>
          ) : null}
        </div>
      </div>
      <TopupSheet open={topup} onClose={() => setTopup(false)} returnTo="bank" onPaid={() => setTopup(false)} />
    </div>
  );
}
