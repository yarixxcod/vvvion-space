import { VubleIcon } from "./vuble-coin";
import { PageLoader } from "./page-loader";
import { localizeKnownUiError } from "@/lib/public-ui-error";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { PurchaseSheet } from "@/components/yaronetic/purchase-sheet";
import { fmtRubApprox } from "@/lib/pay/format";
import { getGiftDesk, sellReceivedGift, sendGift, type GiftInboxItem, type GiftItem } from "@/lib/social/gifts";
import { lookupHandle } from "@/lib/social/handles";
import { forgetGiftTo, wantedGift } from "@/lib/social/gift-to";
import { haptic } from "@/lib/haptic";
import { readUiLang, txNow, useLang, useTx } from "@/lib/lang";
import { uiLocale } from "@/lib/ui-format";

import { CatalogArt, giftRarity } from "@/components/yaronetic/catalog-art";

function GiftArt({ sku, compact = false }: { sku: string; compact?: boolean }) {
  return <CatalogArt kind="gifts" id={sku.replace(/^gift:/, "")} className={compact ? "size-14 rounded-xl" : "aspect-square w-full rounded-2xl"} sizes={compact ? "56px" : "(min-width: 1024px) 300px, 45vw"} />;
}

export function GiftDesk({ balance, verified, onDone, onNeed }: { balance: number; verified: boolean; onDone: () => void; onNeed: (missing: number) => void }) {
  const tx = useTx();
  const locale = uiLocale(useLang());
  const [gifts, setGifts] = useState<GiftItem[]>([]);
  const [inbox, setInbox] = useState<GiftInboxItem[]>([]);
  const [self, setSelf] = useState(false);
  const [handle, setHandle] = useState(wantedGift);
  useEffect(() => forgetGiftTo, []);
  const [note, setNote] = useState("");
  const [found, setFound] = useState<string | null>(null);
  const [verifiedHandle, setVerifiedHandle] = useState<string | null>(null);
  const [lookupState, setLookupState] = useState<"idle" | "checking" | "found" | "missing" | "error">("idle");
  const [pick, setPick] = useState<GiftItem | null>(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const [deskState, setDeskState] = useState<"loading" | "ready" | "error">("loading");

  async function load() {
    setDeskState("loading");
    try {
      const desk = await getGiftDesk();
      setGifts(desk.gifts);
      setInbox(desk.inbox);
      setDeskState("ready");
    } catch (error) {
      setDeskState("error");
      throw error;
    }
  }

  useEffect(() => {
    void load().catch(() => undefined);
  }, []);

  useEffect(() => {
    const raw = handle.trim().replace(/^@/, "");
    let active = true;

    // Never leave a previous recipient selected while a new handle is checked.
    setFound(null);
    setVerifiedHandle(null);
    setLookupState(raw.length < 3 ? "idle" : "checking");
    if (raw.length < 3) return;

    const timer = window.setTimeout(() => {
      void lookupHandle({ data: { handle: raw } })
        .then((hit) => {
          if (active) {
            setFound(hit ? hit.name : null);
            setVerifiedHandle(hit ? raw : null);
            setLookupState(hit ? "found" : "missing");
          }
        })
        .catch(() => {
          if (active) {
            setFound(null);
            setVerifiedHandle(null);
            setLookupState("error");
          }
        });
    }, 250);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [handle]);

  return (
    <div className="mt-3 space-y-3">
      <section className="rounded-3xl border border-line bg-bg px-4 py-4">
        <div className="flex items-center justify-between gap-3"><p className="text-sm font-medium">{tx({ ru: "Кому", en: "To", kk: "Кімге" })}</p><div className="flex rounded-full border border-line p-1">{[{ value: false, label: tx({ ru: "Другому", en: "Someone else", kk: "Басқаға" }) }, { value: true, label: tx({ ru: "Себе", en: "Myself", kk: "Өзіме" }) }].map((option) => <button key={option.label} type="button" aria-pressed={self === option.value} onClick={() => setSelf(option.value)} className={`press min-h-9 rounded-full px-4 text-xs ${self === option.value ? "bg-accent text-accent-fg" : "text-muted"}`}>{option.label}</button>)}</div></div>
        {self ? <p className="mt-3 text-sm text-muted">{tx({ ru: "Выберите подарок для себя. Он появится в вашей коллекции в профиле.", en: "Choose a gift for yourself. It appears in the collection of your profile.", kk: "Өзіңізге сыйлық таңдаңыз. Ол профиліңіздегі жинаққа түседі." })}</p> : <>
        <p className="mt-1 text-xs text-faint">{tx({ ru: "Нужен юзернейм человека. Свой задаётся в профиле.", en: "You need the username of the person. Yours is set in the profile.", kk: "Адамның пайдаланушы аты керек. Өзіңіздікі профильде беріледі." })}</p>
        <input
          className="field mt-3"
          value={handle}
          placeholder="@username"
          aria-label={tx({ ru: "Юзернейм получателя", en: "Username of the recipient", kk: "Алушының пайдаланушы аты" })}
          aria-describedby="gift-recipient-status"
          maxLength={21}
          onChange={(event) => setHandle(event.target.value.toLowerCase())}
        />
        <p id="gift-recipient-status" role="status" aria-live="polite" className="mt-1 min-h-5 text-xs text-muted">{lookupState === "checking" ? tx({ ru: "Проверяем юзернейм…", en: "Checking the username…", kk: "Пайдаланушы аты тексерілуде…" }) : lookupState === "found" && found ? tx({ ru: `Это ${found}`, en: `This is ${found}`, kk: `Бұл — ${found}` }) : lookupState === "missing" ? tx({ ru: "Такого юзернейма нет", en: "No such username", kk: "Ондай пайдаланушы аты жоқ" }) : lookupState === "error" ? tx({ ru: "Не удалось проверить юзернейм. Попробуйте ещё раз.", en: "Could not check the username. Try again.", kk: "Пайдаланушы атын тексеру мүмкін болмады. Қайта көріңіз." }) : ""}</p>
        </>}
        <label className="mt-2 block text-xs text-faint">
          {tx({ ru: "Записка, необязательно", en: "A note, optional", kk: "Жазба, міндетті емес" })}
          <input className="field mt-1" value={note} maxLength={80} onChange={(event) => setNote(event.target.value)} />
        </label>
      </section>
      {deskState === "loading" && gifts.length === 0 ? (
        <PageLoader />
      ) : null}
      {deskState === "error" ? (
        <div role="alert" className="rounded-2xl border border-line bg-elev p-4 text-sm">
          <p>{tx({ ru: "Не удалось загрузить подарки. Проверьте соединение.", en: "Could not load the gifts. Check the connection.", kk: "Сыйлықтар жүктелмеді. Байланысты тексеріңіз." })}</p>
          <button type="button" className="press mt-3 min-h-11 rounded-xl border border-line px-4" onClick={() => void load().catch(() => undefined)}>{tx({ ru: "Повторить", en: "Try again", kk: "Қайталау" })}</button>
        </div>
      ) : null}
      {deskState === "ready" && gifts.length === 0 ? (
        <p role="status" className="rounded-2xl border border-line bg-elev px-4 py-6 text-center text-sm text-muted">{tx({ ru: "Подарки пока недоступны.", en: "Gifts are not available yet.", kk: "Сыйлықтар әзірге қолжетімсіз." })}</p>
      ) : null}
      <ul className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        {gifts.map((gift) => (
          <li key={gift.sku} className="catalog-card group flex min-w-0 flex-col rounded-3xl border border-line bg-elev p-3 transition-[border-color,box-shadow,transform] duration-200 hover:border-line-strong hover:shadow-[var(--shadow)] motion-reduce:transform-none">
            <div className="catalog-art-stage"><GiftArt sku={gift.sku} /><span className="catalog-rarity" data-tier={giftRarity(gift.price).tier}>{tx(giftRarity(gift.price).label)}</span></div>
            <p className="mt-3 text-base font-semibold leading-tight">{gift.title}</p>
            <p className="mt-1 text-xs text-muted">{gift.note}</p>
            <p className="mt-auto pt-3 text-sm font-semibold tabular-nums">
              <span className="inline-flex items-center gap-1.5"><VubleIcon />{gift.price.toLocaleString(locale)} вуб.</span><span className="mt-0.5 block text-xs font-normal text-faint">{fmtRubApprox(gift.price)}</span>
            </p>
            <button type="button" className="press mt-3 min-h-11 w-full rounded-2xl border border-line-strong px-3 text-sm font-medium transition-colors hover:bg-subtle" onClick={() => setPick(gift)}>
              {self ? tx({ ru: "Купить себе", en: "Buy for myself", kk: "Өзіме алу" }) : tx({ ru: "Подарить", en: "Send", kk: "Сыйлау" })}
            </button>
          </li>
        ))}
      </ul>
      {inbox.length ? (
        <section className="rounded-3xl border border-line bg-bg px-4 py-4">
          <p className="text-xs tracking-[0.22em] text-faint uppercase">{tx({ ru: "Вам подарили", en: "Your gifts", kk: "Сізге сыйлады" })}</p>
          <ul className="mt-2 space-y-2">
            {inbox.map((item) => (
              <li key={item.id} className="flex gap-3 rounded-2xl border border-line bg-elev p-3 text-sm">
                <GiftArt sku={item.sku} compact />
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{item.title}</p>
                  <p className="break-words text-xs text-muted">{item.fromHandle ? `@${item.fromHandle}` : item.fromName}</p>
                  {item.note ? <p className="mt-1 break-words text-xs text-faint">{item.note}</p> : null}
                  <button type="button" disabled={busy} className="press mt-2 min-h-9 rounded-xl border border-line px-3 text-xs disabled:opacity-40" onClick={() => {
                    if (!window.confirm(tx({ ru: `Продать «${item.title}» за ${item.resaleValue} вублей? Отменить продажу нельзя.`, en: `Sell “${item.title}” for ${item.resaleValue} Vubli? This cannot be undone.`, kk: `«${item.title}» сыйлығын ${item.resaleValue} вубльге сатасыз ба? Қайтару мүмкін емес.` }))) return;
                    setBusy(true);
                    void sellReceivedGift({ data: { id: item.id } })
                      .then(({ amount }) => { toast.success(tx({ ru: `Продано за ${amount} вублей`, en: `Sold for ${amount} Vubli`, kk: `${amount} вубльге сатылды` })); onDone(); return load(); })
                      .catch((err: unknown) => toast.error(localizeKnownUiError(err, readUiLang()) ?? txNow({ ru: "Не удалось продать подарок", en: "Could not sell the gift", kk: "Сыйлықты сату мүмкін болмады" })))
                      .finally(() => setBusy(false));
                  }}>{tx({ ru: "Продать", en: "Sell", kk: "Сату" })} · <span className="inline-flex items-center gap-1.5"><VubleIcon />{item.resaleValue.toLocaleString(locale)} вуб.</span></button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <PurchaseSheet
        open={Boolean(pick)}
        title={pick ? tx({ ru: `Подарок «${pick.title}»`, en: `Gift “${pick.title}”`, kk: `«${pick.title}» сыйлығы` }) : tx({ ru: "Подарок", en: "Gift", kk: "Сыйлық" })}
        detail={self ? tx({ ru: "Подарок появится в вашей коллекции. Спишется с вашей карты.", en: "The gift goes to your collection. Your card is charged.", kk: "Сыйлық жинағыңызға түседі. Картаңыздан алынады." }) : found && verifiedHandle === handle.trim().replace(/^@/, "") ? tx({ ru: `Получит ${found}. Спишется с вашей карты.`, en: `${found} will get it. Your card is charged.`, kk: `${found} алады. Картаңыздан алынады.` }) : tx({ ru: "Укажите существующий юзернейм.", en: "Enter an existing username.", kk: "Бар пайдаланушы атын жазыңыз." })}
        price={pick?.price ?? 0}
        balance={balance}
        busy={busy}
        onClose={() => { if (!sending.current) setPick(null); }}
        onTopup={(missing) => {
          if (sending.current) return;
          setPick(null);
          onNeed(missing);
        }}
        onConfirm={() => {
          if (!pick || sending.current) return;
          if (!verified) {
            toast.error(tx({ ru: "Сначала подтвердите почту", en: "Confirm your email first", kk: "Алдымен поштаңызды растаңыз" }));
            return;
          }
          if (!self && (!found || !verifiedHandle || verifiedHandle !== handle.trim().replace(/^@/, ""))) {
            toast.error(tx({ ru: "Сначала найдите человека по юзернейму", en: "Find the person by the username first", kk: "Алдымен адамды пайдаланушы аты бойынша табыңыз" }));
            return;
          }
          sending.current = true;
          setBusy(true);
          void sendGift({ data: { sku: pick.sku, self, handle: verifiedHandle ?? "", note, idempotencyKey: crypto.randomUUID() } })
            .then(() => {
              haptic("success");
              toast(self ? tx({ ru: "Подарок теперь в вашей коллекции", en: "The gift is in your collection", kk: "Сыйлық жинағыңызда" }) : tx({ ru: "Подарок отправлен", en: "The gift is sent", kk: "Сыйлық жіберілді" }));
              setPick(null);
              setNote("");
              onDone();
              return load();
            })
            .catch((err: unknown) => {
              haptic("error");
              toast.error(localizeKnownUiError(err, readUiLang()) ?? txNow({ ru: "Не отправилось", en: "Could not send", kk: "Жіберу мүмкін болмады" }));
            })
            .finally(() => {
              sending.current = false;
              setBusy(false);
            });
        }}
      />
    </div>
  );
}

/** Inventory displayed in the actual profile sheet, not in settings. */
export function GiftCollectionCard() {
  const tx = useTx();
  const locale = uiLocale(useLang());
  const [items, setItems] = useState<GiftInboxItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const refresh = () => getGiftDesk().then((desk) => setItems(desk.inbox));
  useEffect(() => {
    void refresh().catch(() => toast.error(txNow({ ru: "Не удалось загрузить подарки", en: "Could not load gifts", kk: "Сыйлықтарды жүктеу мүмкін болмады" }))).finally(() => setLoading(false));
  }, []);
  return (
    <section className="mt-4 rounded-3xl border border-line bg-elev p-4">
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-serif text-xl">{tx({ ru: "Мои подарки", en: "My gifts", kk: "Сыйлықтарым" })}</h3>
        <span className="rounded-full bg-subtle px-3 py-1 text-xs text-muted">{items.length}</span>
      </div>
      <p className="mt-1 text-xs text-muted">{tx({ ru: "Подарки, которые вы получили или купили себе. Можно оставить на память или продать за вубли.", en: "Keep gifts you've received or bought for yourself, or sell them for Vubli.", kk: "Алынған немесе өзіңізге сатып алған сыйлықтарды сақтауға не Вублиге сатуға болады." })}</p>
      {loading ? <PageLoader compact label={tx({ ru: "Загружаем коллекцию…", en: "Loading collection…", kk: "Жинақ жүктелуде…" })} /> : items.length === 0 ? <p className="mt-3 text-sm text-faint">{tx({ ru: "Пока подарков нет.", en: "No gifts yet.", kk: "Сыйлықтар әлі жоқ." })}</p> : (
        <ul className="mt-3 grid grid-cols-2 gap-2">
          {items.map((item) => (
            <li key={item.id} className="flex min-w-0 flex-col items-center rounded-2xl border border-line bg-bg p-3 text-center">
              <GiftArt sku={item.sku} />
              <p className="mt-2 w-full truncate text-sm font-medium" title={item.title}>{item.title}</p>
              <p className="w-full truncate text-xs text-muted">{item.fromHandle ? `@${item.fromHandle}` : item.fromName}</p>
              <time dateTime={item.createdAt} className="mt-1 text-[11px] text-faint">{new Date(item.createdAt).toLocaleDateString(locale)}</time>
              <button type="button" disabled={busyId !== null} className="press mt-3 min-h-9 w-full rounded-xl border border-line px-2 text-xs disabled:opacity-40"
                onClick={() => {
                  if (!window.confirm(tx({ ru: `Продать «${item.title}» за ${item.resaleValue} вублей? Отменить нельзя.`, en: `Sell “${item.title}” for ${item.resaleValue} Vubli? This cannot be undone.`, kk: `«${item.title}» сыйлығын ${item.resaleValue} Вублиге сатасыз ба? Бұл әрекетті қайтару мүмкін емес.` }))) return;
                  setBusyId(item.id);
                  void sellReceivedGift({ data: { id: item.id } })
                    .then(({ amount }) => { toast.success(tx({ ru: `Продано за ${amount} вублей`, en: `Sold for ${amount} Vubli`, kk: `${amount} Вублиге сатылды` })); window.dispatchEvent(new Event("vv-wallet-refresh")); return refresh(); })
                    .catch((err: unknown) => toast.error(localizeKnownUiError(err, readUiLang()) ?? txNow({ ru: "Продажа не удалась", en: "Could not sell the gift", kk: "Сыйлықты сату мүмкін болмады" })))
                    .finally(() => setBusyId(null));
                }}>
                {busyId === item.id ? tx({ ru: "Продаём…", en: "Selling…", kk: "Сатылуда…" }) : tx({ ru: `Продать · ${item.resaleValue} вуб.`, en: `Sell · ${item.resaleValue} Vubli`, kk: `Сату · ${item.resaleValue} Вубли` })}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
