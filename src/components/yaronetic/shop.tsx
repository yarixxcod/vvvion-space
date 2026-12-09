import { ChevronRight, Plus } from "lucide-react";
import { VubleIcon } from "./vuble-coin";
import { SectionUnavailable } from "@/components/yaronetic/section-unavailable";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useCircleNest } from "@/lib/circle-history";
import { PageLoader } from "@/components/yaronetic/page-loader";
import { refreshFaceMarks } from "@/components/yaronetic/person-face";
import { PurchaseSheet } from "@/components/yaronetic/purchase-sheet";
import { TopupSheet } from "@/components/yaronetic/topup-sheet";
import { VerifyMailButton } from "@/components/yaronetic/verify-mail";
import { getBank, type BankSnapshot } from "@/lib/social/bank";
import { getPersonaShop, setActivePersona, type PersonaShop } from "@/lib/social/personas";
import { getPremium, type PremiumState } from "@/lib/social/premium";
import { getMegaOffer, type MegaOffer } from "@/lib/social/mega";
import { getVpnShowcase, type VpnShowcase } from "@/lib/social/vpn";
import { fmtRubApprox, fmtVub } from "@/lib/pay/format";
import { CatalogArt } from "@/components/yaronetic/catalog-art";
import { artSrcSet } from "@/lib/art-srcset";
import { writeLivePersona } from "@/lib/social/persona-live";
import { GiftDesk } from "@/components/yaronetic/gift-desk";
import { getShopShelf } from "@/lib/social/prices";
import { localizePersona } from "@/lib/social/persona-label";
import { txNow, useLang, useTx } from "@/lib/lang";
import { haptic } from "@/lib/haptic";
import { isNetworkError, loadError } from "@/lib/load-error";

const SECTIONS = [
  ["main", { ru: "Главное", en: "Featured", kk: "Басты" }],
  ["subs", { ru: "Подписки", en: "Subscriptions", kk: "Жазылымдар" }],
  ["ai", { ru: "ИИ", en: "AI", kk: "ЖИ" }],
  ["storage", { ru: "Хранилище", en: "Storage", kk: "Сақтау орны" }],
  ["look", { ru: "Роли и персонажи", en: "Roles and characters", kk: "Рөлдер мен кейіпкерлер" }],
  ["gifts", { ru: "Подарки", en: "Gifts", kk: "Сыйлықтар" }],
] as const;

type Section = (typeof SECTIONS)[number][0];

type Intent = { sku: string; title: string; price: number; detail: string };

function formatUntil(value: string | null, locale: string) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString(locale, { day: "numeric", month: "long" });
}

function isSection(value: string | undefined): value is Section {
  return SECTIONS.some((item) => item[0] === value);
}

export function Shop() {
  const lang = useLang();
  const tx = useTx();
  const locale = tx({ ru: "ru-RU", en: "en-GB", kk: "kk-KZ" });
  const untilLabel = (value: string | null) => formatUntil(value, locale);
  const navigate = useNavigate();
  const search = useSearch({ from: "/" });
  const [bank, setBank] = useState<BankSnapshot | null>(null);
  const [premium, setPremium] = useState<PremiumState | null>(null);
  const [vpn, setVpn] = useState<VpnShowcase | null>(null);
  const [mega, setMega] = useState<MegaOffer | null>(null);
  const [shop, setShop] = useState<PersonaShop | null>(null);
  const [people, setPeople] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [intent, setIntent] = useState<Intent | null>(null);
  const [topup, setTopup] = useState(false);
  const [needVub, setNeedVub] = useState<number | undefined>(undefined);
  const [shelf, setShelf] = useState({ boost: 1000, disk: 1000 });
  const keys = useRef(new Map<string, string>());
  const section: Section = isSection(search.s) ? search.s : "main";
  useCircleNest(people, () => setPeople(false));
  useEffect(() => {
    if (!people) return;
    window.dispatchEvent(new CustomEvent("vv-circle-nested", { detail: true }));
    return () => {
      window.dispatchEvent(new CustomEvent("vv-circle-nested", { detail: false }));
    };
  }, [people]);

  async function load() {
    const [nextBank, nextPremium, nextShop, nextVpn, nextMega, nextShelf] = await Promise.all([
      getBank(),
      getPremium(),
      getPersonaShop(),
      getVpnShowcase(),
      getMegaOffer(),
      getShopShelf(),
    ]);
    setBank(nextBank);
    setPremium(nextPremium);
    setShop(nextShop);
    setVpn(nextVpn);
    setMega(nextMega);
    setShelf(nextShelf);
    setError(null);
  }

  useEffect(() => {
    void load().catch((err: unknown) => setError(err instanceof Error ? err.message : txNow({ ru: "Магазин сейчас закрыт", en: "The shop is unavailable", kk: "Дүкен қазір қолжетімсіз" })));
  }, []);

  useEffect(() => {
    const refresh = () => { void load().catch(() => undefined); };
    window.addEventListener("vv-wallet-refresh", refresh);
    return () => window.removeEventListener("vv-wallet-refresh", refresh);
  }, []);

  function pick(next: Section) {
    void navigate({
      to: "/",
      search: (prev) => ({ ...prev, place: "shop", s: next === "main" ? undefined : next }),
      replace: true,
    });
  }

  function ask(next: Intent, verified = true) {
    if (!verified) return;
    setIntent(next);
  }

  async function confirm() {
    if (!intent || busy) return;
    let key = keys.current.get(intent.sku);
    if (!key) {
      key = crypto.randomUUID();
      keys.current.set(intent.sku, key);
    }
    setBusy(true);
    try {
      const res = await fetch("/api/shop/purchase", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ sku: intent.sku, idempotencyKey: key }),
      });
      const body = (await res.json().catch(() => ({}))) as { message?: string; balance?: number };
      if (!res.ok) throw new Error(body.message || tx({ ru: "Покупка не прошла", en: "Purchase failed", kk: "Сатып алу сәтсіз аяқталды" }));
      keys.current.delete(intent.sku);
      await load();
      if (intent.sku === "premium") refreshFaceMarks();
      haptic("success");
      toast(tx({ ru: "Покупка оформлена", en: "Purchase complete", kk: "Сатып алу аяқталды" }));
      setIntent(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : tx({ ru: "Покупка не прошла", en: "Purchase failed", kk: "Сатып алу сәтсіз аяқталды" }));
      haptic("error");
    } finally {
      setBusy(false);
    }
  }

  function refill(short?: number) {
    setNeedVub(short);
    setTopup(true);
    setIntent(null);
  }

  if (error && isNetworkError(error)) return <SectionUnavailable retry={() => void load().catch((err) => setError(err instanceof Error ? err.message : tx({ ru: "Магазин сейчас закрыт", en: "The shop is unavailable", kk: "Дүкен қазір қолжетімсіз" })))} />;
  if (error) {
    return (
      <div className="p-4">
        <p className="text-sm text-danger">{loadError(error, tx({ ru: "Магазин сейчас закрыт", en: "The shop is unavailable", kk: "Дүкен қазір қолжетімсіз" }))}</p>
        <button type="button" className="press mt-3 min-h-11 rounded-xl border border-line px-3 text-sm" onClick={() => void load().catch((err) => setError(err instanceof Error ? err.message : tx({ ru: "Магазин сейчас закрыт", en: "The shop is unavailable", kk: "Дүкен қазір қолжетімсіз" })))}>
          {tx({ ru: "Повторить", en: "Retry", kk: "Қайталау" })}
        </button>
      </div>
    );
  }

  if (!bank || !premium) return <PageLoader />;

  const sheets = (
    <>
      <PurchaseSheet
        open={Boolean(intent)}
        title={intent?.title ?? ""}
        price={intent?.price ?? 0}
        balance={bank.balance}
        detail={intent?.detail ?? ""}
        busy={busy}
        onClose={() => setIntent(null)}
        onConfirm={() => void confirm()}
        onTopup={(short) => refill(short)}
      />
      <TopupSheet
        open={topup || (search.place === "shop" && Boolean(search.topup))}
        existingId={search.place === "shop" ? search.topup : null}
        returnTo="shop"
        needVub={needVub}
        onClose={() => {
          setTopup(false);
          setNeedVub(undefined);
          if (search.topup) {
            void navigate({ to: "/", search: (prev) => ({ ...prev, topup: undefined }), replace: true });
          }
        }}
        onPaid={() => void load()}
      />
    </>
  );

  if (people) {
    return (
      <div className="flex h-full min-h-0 flex-col">
        <div className="mx-auto w-full max-w-[980px] px-4 pt-3">
          <button type="button" className="press mb-2 min-h-11 rounded-xl border border-line bg-elev px-3.5 text-sm" onClick={() => setPeople(false)}>
            {tx({ ru: "← В магазин", en: "← Back to shop", kk: "← Дүкенге қайту" })}
          </button>
          <h2 className="font-serif text-2xl tracking-tight md:text-3xl">{tx({ ru: "Роли и персонажи", en: "Roles and characters", kk: "Рөлдер мен кейіпкерлер" })}</h2>
          <p className="mt-1 text-xs text-faint md:text-sm">
            {tx({ ru: "Психолог, маркетолог, повар и программист бесплатны. Остальные покупаются. Premium по-прежнему открывает всех.", en: "The psychologist, marketer, chef and programmer are free. Premium includes every character.", kk: "Психолог, маркетолог, аспаз және бағдарламашы тегін. Premium барлық кейіпкерді ашады." })}
          </p>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
          {shop ? (
            <ul className="mx-auto grid w-full max-w-[980px] grid-cols-2 gap-3 md:grid-cols-3">
              {shop.items.map((item) => localizePersona(item, lang)).map((item) => (
                <li key={item.id} className="catalog-card flex min-w-0 flex-col justify-between rounded-3xl border border-line bg-elev p-3">
                  <div>
                    <CatalogArt kind="personas" id={item.id} alt={item.name} className="aspect-square w-full rounded-2xl" sizes="(min-width: 768px) 300px, 45vw" />
                    <p className="mt-2.5 text-sm font-semibold">{item.name}</p>
                    <p className="mt-0.5 min-h-8 text-xs leading-snug text-faint">{item.role}</p>
                  </div>
                  <div className="mt-3 border-t border-line pt-2.5">
                    {item.free ? (
                      <p className="text-sm font-medium text-muted">{tx({ ru: "Бесплатно", en: "Free", kk: "Тегін" })}</p>
                    ) : (
                      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                        <span className="font-serif text-lg tabular-nums"><VublePrice amount={item.price} /></span>
                        <span className="text-xs text-faint">{fmtRubApprox(item.price)}</span>
                      </div>
                    )}
                    {item.owned || item.viaPremium ? (
                      <>
                        {item.free ? null : (
                          <p className="mt-1 text-[11px] text-muted">
                            {item.owned ? tx({ ru: "В коллекции", en: "In your collection", kk: "Жинағыңызда" }) : tx({ ru: "Доступен с Premium", en: "Included with Premium", kk: "Premium-ға кіреді" })}
                          </p>
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          className={`press mt-2 min-h-11 w-full rounded-xl border text-sm font-medium disabled:opacity-50 ${shop.activeId === item.id ? "border-accent bg-accent/15 text-fg" : "border-line-strong"}`}
                          onClick={() => {
                            setBusy(true);
                            void setActivePersona({ data: item.id })
                              .then((next) => {
                                setShop(next);
                                writeLivePersona(next.activeId);
                                toast.success(tx({ ru: `Выбран персонаж «${item.name}»`, en: `Selected ${item.name}`, kk: `${item.name} таңдалды` }));
                              })
                              .catch((err: unknown) => toast.error(loadError(err instanceof Error ? err.message : "", tx({ ru: "Не удалось выбрать персонажа", en: "Could not select the character", kk: "Кейіпкерді таңдау мүмкін болмады" }))))
                              .finally(() => setBusy(false));
                          }}
                        >
                          {shop.activeId === item.id ? tx({ ru: "Выбран", en: "Selected", kk: "Таңдалды" }) : tx({ ru: "Выбрать", en: "Select", kk: "Таңдау" })}
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="press mt-2 min-h-11 w-full rounded-xl border border-line-strong bg-transparent text-sm font-medium hover:bg-subtle"
                        onClick={() => ask({ sku: `persona:${item.id}`, title: item.name, price: item.price, detail: tx({ ru: "Персонаж останется и после подписки.", en: "Keep this character after your subscription ends.", kk: "Жазылым аяқталғанда да кейіпкер сізде қалады." }) })}
                      >
                        {tx({ ru: "Купить", en: "Buy", kk: "Сатып алу" })}
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <PageLoader compact />
          )}
        </div>
        {sheets}
      </div>
    );
  }

  const show = (name: Section) => section === "main" || section === name;
  const owned = [...new Set([
    premium.active ? tx({ ru: `Premium до ${untilLabel(premium.until)}`, en: `Premium until ${untilLabel(premium.until)}`, kk: `Premium: ${untilLabel(premium.until)} дейін` }) : "",
    vpn?.active ? tx({ ru: `Connect до ${untilLabel(vpn.until)}`, en: `Connect until ${untilLabel(vpn.until)}`, kk: `Connect: ${untilLabel(vpn.until)} дейін` }) : "",
    mega?.active ? tx({ ru: `Мегадиск до ${untilLabel(mega.until)}`, en: `Megadisk until ${untilLabel(mega.until)}`, kk: `Мегадиск: ${untilLabel(mega.until)} дейін` }) : "",
    ...(shop?.items.filter((item) => item.owned && !item.free).map((item) => item.name) ?? []),
  ].filter(Boolean))];

  const premiumPerks = [
    tx({ ru: "Лимит ×2, если задан", en: "Double any daily cap", kk: "Лимит болса, ×2" }),
    tx({ ru: "+500 МБ на диске", en: "+500 MB Disk", kk: "+500 МБ диск" }),
    tx({ ru: "Все персонажи", en: "All characters", kk: "Барлық кейіпкер" }),
    tx({ ru: "Сиреневая рамка", en: "Lilac border", kk: "Күлгін жиек" }),
  ];

  return (
    <div className="h-full overflow-y-auto px-3 pt-3 pb-8 md:px-6">
      <div className="mx-auto w-full max-w-[980px]">
        <div className="sticky top-0 z-10 -mx-3 mb-4 flex items-center justify-between gap-2 border-b border-line bg-bg/95 px-3 py-2 md:mx-0 md:rounded-2xl md:border md:bg-elev md:px-4">
          <div className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-1">
            <span className="hidden text-[11px] font-semibold tracking-[0.18em] text-muted uppercase md:inline">
              {tx({ ru: "Кошелёк", en: "Wallet", kk: "Әмиян" })}
            </span>
            <button type="button" className="press flex min-h-11 min-w-0 flex-wrap items-center gap-x-2 rounded-2xl border border-line bg-bg px-3 py-1.5 text-left text-sm font-medium tabular-nums" onClick={() => refill()}>
              <VublePrice amount={bank.balance} />
              <span className="text-xs text-muted">{fmtRubApprox(bank.balance)}</span>
            </button>
          </div>
          <button type="button" className="press inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-2xl bg-accent px-3 text-sm font-semibold text-accent-fg sm:px-4" onClick={() => refill()}>
            <Plus size={16} aria-hidden="true" />
            {tx({ ru: "Пополнить", en: "Top up", kk: "Толықтыру" })}
          </button>
        </div>

        <nav aria-label={tx({ ru: "Разделы магазина", en: "Shop sections", kk: "Дүкен бөлімдері" })} className="-mx-0.5 flex gap-2 overflow-x-auto px-0.5 pt-0.5 pb-1.5">
          {SECTIONS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={section === id}
              className={`press min-h-11 shrink-0 rounded-full border px-3.5 text-sm transition-colors ${section === id ? "border-accent bg-accent/12 font-semibold text-fg" : "border-line bg-transparent text-muted hover:text-fg"}`}
              onClick={() => pick(id)}
            >
              {tx(label)}
            </button>
          ))}
        </nav>

        {/* Owned Badges */}
        {show("main") && owned.length ? (
          <section className="mt-4 rounded-3xl border border-line bg-elev/60 px-4 py-3.5">
            <p className="text-[11px] font-medium tracking-[0.2em] text-faint uppercase">{tx({ ru: "Ваши покупки", en: "Your purchases", kk: "Сатып алғандарыңыз" })}</p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {owned.map((line) => (
                <span key={line} className="inline-flex items-center rounded-full border border-line-strong/60 bg-bg px-3 py-1 text-xs font-medium text-fg">
                  {line}
                </span>
              ))}
            </div>
          </section>
        ) : null}

        {/* VVVION PREMIUM Hero Card (2-column split on desktop) */}
        {show("subs") ? (
          <section className="mt-4 overflow-hidden rounded-3xl border border-line bg-elev shadow-sm">
            <div className="grid md:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
              <div className="bg-elev bg-[radial-gradient(ellipse_at_top_left,color-mix(in_oklab,var(--accent)_26%,transparent),transparent_84%)] px-5 py-5">
                <p className="text-[11px] font-semibold tracking-[0.22em] text-accent uppercase">VVVION PREMIUM</p>
                <h3 className="mt-1.5 font-serif text-3xl tracking-tight md:text-4xl">
                  {premium.active ? tx({ ru: "Действует", en: "Active", kk: "Белсенді" }) : tx({ ru: `${premium.days} дней`, en: `${premium.days} days`, kk: `${premium.days} күн` })}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-muted">
                  {premium.active
                    ? tx({ ru: `До ${untilLabel(premium.until)}. Продление добавит ещё ${premium.days} дней.`, en: `Until ${untilLabel(premium.until)}. Renew to add ${premium.days} more days.`, kk: `${untilLabel(premium.until)} дейін. Ұзартсаңыз, тағы ${premium.days} күн қосылады.` })
                    : tx({ ru: "Двойной дневной лимит, если он задан. Плюс 500 МБ на диске, пока подписка жива. Все персонажи без отдельной покупки. Сиреневая окантовка аватарки.", en: "Double your daily limit, if set. Get 500 MB of extra storage while subscribed, all characters without separate purchases, and a lilac avatar border.", kk: "Күндік лимит болса, ол екі еселенеді. Жазылым кезінде дискіге 500 МБ қосылады, барлық кейіпкер қолжетімді, ал аватарға күлгін жиек беріледі." })}
                </p>
                <div className="mt-3.5 flex flex-wrap gap-1.5">
                  {premiumPerks.map((perk) => (
                    <span key={perk} className="rounded-full border border-line-strong/40 bg-bg/50 px-2.5 py-1 text-[11px] font-medium text-fg">
                      {perk}
                    </span>
                  ))}
                </div>
              </div>
              <div className="flex flex-col justify-between border-t border-line bg-elev px-5 py-5 md:border-t-0 md:border-s">
                <div>
                  <p className="text-xs uppercase tracking-[0.18em] text-faint">{tx({ ru: "Стоимость", en: "Price", kk: "Бағасы" })}</p>
                  <p className="mt-1 font-serif text-3xl tabular-nums"><VublePrice amount={premium.price} /></p>
                  <p className="mt-0.5 text-xs text-muted">{fmtRubApprox(premium.price)}</p>
                </div>
                <div className="mt-4">
                  {premium.verified ? (
                    <button
                      type="button"
                      className="press min-h-11 w-full rounded-2xl bg-accent text-sm font-semibold text-accent-fg"
                      onClick={() => ask({ sku: "premium", title: "Premium", price: premium.price, detail: tx({ ru: `Подписка продлится на ${premium.days} дней.`, en: `Extend the subscription by ${premium.days} days.`, kk: `Жазылым ${premium.days} күнге ұзартылады.` }) })}
                    >
                      {premium.active ? tx({ ru: "Продлить", en: "Renew", kk: "Ұзарту" }) : tx({ ru: "Открыть", en: "Activate", kk: "Іске қосу" })}
                    </button>
                  ) : (
                    <VerifyMailButton onVerified={() => void load()} />
                  )}
                </div>
              </div>
            </div>
          </section>
        ) : null}

        {/* Responsive 2-column Goods Grid on Desktop */}
        <div className="grid grid-cols-1 gap-3 not-empty:mt-3 md:grid-cols-2">
          {show("subs") ? (
            <Goods
              kicker="CONNECT"
              title={tx({ ru: `Ссылка на ${vpn?.days ?? 30} дней`, en: `Link valid for ${vpn?.days ?? 30} days`, kk: `${vpn?.days ?? 30} күндік сілтеме` })}
              body={vpn?.active ? tx({ ru: `Действует до ${untilLabel(vpn.until)}. Продление не меняет ссылку.`, en: `Active until ${untilLabel(vpn.until)}. Renewal keeps the same link.`, kk: `${untilLabel(vpn.until)} дейін белсенді. Ұзартқанда сілтеме өзгермейді.` }) : tx({ ru: "Сама ссылка и QR остаются в сервисе Connect.", en: "The link and QR code are available in Connect.", kk: "Сілтеме мен QR коды Connect сервисінде болады." })}
              price={vpn?.price ?? 2000}
              action={
                vpn?.verified === false ? (
                  <VerifyMailButton onVerified={() => void load()} />
                ) : (
                  <button type="button" className="press min-h-11 rounded-xl border border-line-strong bg-transparent px-4 text-sm font-medium hover:bg-subtle" onClick={() => ask({ sku: "vpn", title: "Connect", price: vpn?.price ?? 2000, detail: tx({ ru: `Ссылка Connect будет действовать ${vpn?.days ?? 30} дней.`, en: `The Connect link will be valid for ${vpn?.days ?? 30} days.`, kk: `Connect сілтемесі ${vpn?.days ?? 30} күн жарамды болады.` }) })}>
                    {vpn?.active ? tx({ ru: "Продлить", en: "Renew", kk: "Ұзарту" }) : tx({ ru: "Купить", en: "Buy", kk: "Сатып алу" })}
                  </button>
                )
              }
            />
          ) : null}

          {show("storage") ? (
            <Goods
              kicker={tx({ ru: "МЕГАДИСК", en: "MEGADISK", kk: "МЕГАДИСК" })}
              title={tx({ ru: `2 ГБ на ${mega?.days ?? 30} дней`, en: `2 GB for ${mega?.days ?? 30} days`, kk: `${mega?.days ?? 30} күнге 2 ГБ` })}
              body={mega?.active ? tx({ ru: `Действует до ${untilLabel(mega.until)}. Продление не стирает файлы.`, en: `Active until ${untilLabel(mega.until)}. Renewing does not delete files.`, kk: `${untilLabel(mega.until)} дейін белсенді. Ұзартқанда файлдар өшірілмейді.` }) : tx({ ru: "Скачивание можно оставить в кэше браузера. Диск живёт отдельно от картинок чата.", en: "Downloads can stay in your browser cache. This storage is separate from chat images.", kk: "Жүктемелерді браузер кэшінде сақтауға болады. Бұл сақтау орны чаттағы суреттерден бөлек." })}
              price={mega?.price ?? 1500}
              action={
                mega?.verified === false ? (
                  <VerifyMailButton onVerified={() => void load()} />
                ) : (
                  <button type="button" className="press min-h-11 rounded-xl border border-line-strong bg-transparent px-4 text-sm font-medium hover:bg-subtle" onClick={() => ask({ sku: "mega", title: tx({ ru: "Мегадиск", en: "Megadisk", kk: "Мегадиск" }), price: mega?.price ?? 1500, detail: tx({ ru: `Мегадиск на ${mega?.days ?? 30} дней, 2 ГБ.`, en: `Megadisk for ${mega?.days ?? 30} days with 2 GB of storage.`, kk: `Мегадиск: ${mega?.days ?? 30} күнге 2 ГБ.` }) })}>
                    {mega?.active ? tx({ ru: "Продлить", en: "Renew", kk: "Ұзарту" }) : tx({ ru: "Купить", en: "Buy", kk: "Сатып алу" })}
                  </button>
                )
              }
            />
          ) : null}

          {show("ai") ? (
            <Goods
              kicker={tx({ ru: "ИИ", en: "AI", kk: "ЖИ" })}
              title={tx({ ru: "Сутки подлиннее", en: "Daily limit boost", kk: "Күндік лимитті арттыру" })}
              body={tx({ ru: "Плюс 100 запросов к дневному лимиту на 24 часа, если лимит задан. Оплата сверх лимита поштучно выключена.", en: "Add 100 requests to your daily limit for 24 hours, if a limit is set. Pay-per-request overages are disabled.", kk: "Күндік лимит болса, 24 сағатқа 100 сұрау қосылады. Лимиттен асқан сұрауларға жеке төлем өшірулі." })}
              price={shelf.boost}
              action={
                <button type="button" className="press min-h-11 rounded-xl border border-line-strong bg-transparent px-4 text-sm font-medium hover:bg-subtle" onClick={() => ask({ sku: "boost", title: tx({ ru: "Сутки подлиннее", en: "Daily limit boost", kk: "Күндік лимитті арттыру" }), price: shelf.boost, detail: tx({ ru: "К дневному лимиту запросов добавится 100 на сутки.", en: "Adds 100 requests to the daily limit for 24 hours.", kk: "Күндік лимитке 24 сағатқа 100 сұрау қосылады." }) })}>
                  {tx({ ru: "Купить", en: "Buy", kk: "Сатып алу" })}
                </button>
              }
            />
          ) : null}

          {show("storage") ? (
            <Goods
              kicker={tx({ ru: "ДИСК", en: "DISK", kk: "ДИСК" })}
              title={tx({ ru: "Место на диске", en: "Disk space", kk: "Дискідегі орын" })}
              body={tx({ ru: "Плюс 100 МБ навсегда. Подписка отдельно даёт 500 МБ, пока действует.", en: "Get 100 MB permanently. An active subscription gives a separate 500 MB.", kk: "100 МБ тұрақты қосылады. Белсенді жазылым бөлек 500 МБ береді." })}
              price={shelf.disk}
              action={
                <button type="button" className="press min-h-11 rounded-xl border border-line-strong bg-transparent px-4 text-sm font-medium hover:bg-subtle" onClick={() => ask({ sku: "disk", title: tx({ ru: "Место на диске", en: "Disk space", kk: "Дискідегі орын" }), price: shelf.disk, detail: tx({ ru: "На диске станет на 100 МБ больше.", en: "Adds 100 MB of Disk storage.", kk: "Дискіге 100 МБ қосылады." }) })}>
                  {tx({ ru: "Купить", en: "Buy", kk: "Сатып алу" })}
                </button>
              }
            />
          ) : null}
        </div>

        {/* Roles & Characters Banner */}
        {show("look") ? (
          <button type="button" className="press mt-3 flex w-full items-center gap-3.5 rounded-3xl border border-line bg-elev/70 px-4 py-3.5 text-left transition-colors hover:border-line-strong hover:bg-elev" onClick={() => setPeople(true)}>
            <span className="flex shrink-0 -space-x-2" aria-hidden="true">
              {(shop?.items ?? []).slice(0, 4).map((item) => (
                <img key={item.id} src={item.face} srcSet={artSrcSet(item.face)} sizes="(min-width: 640px) 40px, 28px" width={40} height={40} loading="lazy" decoding="async" alt="" className="size-7 rounded-full border-2 border-bg bg-subtle max-[359px]:nth-[n+3]:hidden sm:size-10" />
              ))}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold">{tx({ ru: "Роли и персонажи", en: "Roles and characters", kk: "Рөлдер мен кейіпкерлер" })}</span>
              <span className="mt-0.5 block text-xs text-faint">{shop ? tx({ ru: `${shop.items.length} ролей и собеседников`, en: `${shop.items.length} roles and companions`, kk: `${shop.items.length} рөл мен кейіпкер` }) : tx({ ru: "Загрузка", en: "Loading", kk: "Жүктелуде" })}</span>
            </span>
            <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden="true" />
          </button>
        ) : null}

        {section === "gifts" && bank ? (
          <GiftDesk
            balance={bank.balance}
            verified={Boolean(premium?.verified)}
            onDone={() => void load()}
            onNeed={(missing) => {
              setNeedVub(missing);
              setTopup(true);
            }}
          />
        ) : null}
      </div>
      {sheets}
    </div>
  );
}

function Goods({ kicker, title, body, price, action }: { kicker: string; title: string; body: string; price: number; action: ReactNode }) {
  return (
    <section className="catalog-card flex flex-col justify-between rounded-3xl border border-line bg-elev/60 px-5 py-4">
      <div>
        <p className="text-[11px] font-medium tracking-[0.2em] text-faint uppercase">{kicker}</p>
        <h3 className="mt-1 font-serif text-2xl tracking-tight">{title}</h3>
        <p className="mt-2 text-sm leading-relaxed text-muted">{body}</p>
      </div>
      <div className="mt-4 flex flex-wrap items-end justify-between gap-x-3 gap-y-2 border-t border-line pt-3.5">
        <div>
          <p className="font-serif text-xl leading-none tabular-nums"><VublePrice amount={price} /></p>
          <p className="mt-1 text-xs text-faint">{fmtRubApprox(price)}</p>
        </div>
        <div>{action}</div>
      </div>
    </section>
  );
}

function VublePrice({ amount }: { amount: number }) {
  return <span className="inline-flex max-w-full items-center gap-1.5"><VubleIcon /><span>{fmtVub(amount)}</span></span>;
}
