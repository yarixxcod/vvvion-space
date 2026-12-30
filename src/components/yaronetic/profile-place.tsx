import { useCallback, useEffect, useState, type ReactNode } from "react";
import { ChevronRight, Eye, Headphones, Info, PencilLine, Plus, Shield, ShoppingBag, SlidersHorizontal, Wallet, type LucideIcon } from "lucide-react";
import { openAccountPanel } from "@/lib/account-panel";
import { useCurrentUser } from "@/lib/auth/use-current-user";
import { useTx } from "@/lib/lang";
import { fmtVub } from "@/lib/pay/format";
import { openPet } from "@/lib/pet/open";
import { getPet } from "@/lib/pet/pet";
import type { PetState } from "@/lib/pet/pet.server";
import type { CircleTab } from "@/lib/places";
import { useReleaseFlag } from "@/lib/release";
import { getBank } from "@/lib/social/bank";
import { readPublicPerson, type PublicPerson } from "@/lib/social/person-card";
import { isFaceVariant } from "./model-face";
import { openPersonCard } from "./person-card";
import { PersonFace } from "./person-face";
import { TopupSheet } from "./topup-sheet";
import { MyFace } from "./worn-look";
import "./main-menu.css";
import "./profile-place.css";

/** Everything about the person, each thing here and nowhere else: the wallet, the shop, the vion, the settings. */
export function ProfilePlace({ admin, onPlace }: { admin: boolean; onPlace: (tab: CircleTab) => void }) {
  const tx = useTx();
  const user = useCurrentUser();
  const release = useReleaseFlag();
  const id = user?.id;
  const [person, setPerson] = useState<PublicPerson | null>(null), [balance, setBalance] = useState<number | null>(null), [pet, setPet] = useState<PetState | null>(null);
  const [topup, setTopup] = useState(false);
  const load = useCallback(() => {
    if (!id) return;
    // Every card stands on its own: one that did not come leaves the others in place.
    void readPublicPerson({ data: { id } }).then(setPerson, () => undefined);
    void getBank({ data: 5 }).then((bank) => setBalance(bank.balance), () => undefined);
    void getPet().then(setPet, () => undefined);
  }, [id]);
  useEffect(() => {
    load();
    window.addEventListener("vv-wallet-refresh", load);
    window.addEventListener("vv-premium-refresh", load);
    return () => { window.removeEventListener("vv-wallet-refresh", load); window.removeEventListener("vv-premium-refresh", load); };
  }, [load]);
  if (!user) return null;
  const name = person?.name || user.displayName || user.primaryEmail || tx({ ru: "Профиль", en: "Profile", kk: "Профиль" });
  return (
    <div className="h-full overflow-y-auto px-4 pt-2 pb-6">
      <div className="pf">
        <section className="pf-hero">
          <PersonFace name={name} image={person?.image ?? user.profileImageUrl} userId={user.id} size={96} pressable={false} />
          <div className="min-w-0">
            <h2>{name}</h2>
            <p>{person?.handle ? `@${person.handle}` : user.primaryEmail}</p>
            {person?.premium || person?.admin ? <p className="pf-tags">{person.premium ? <span>Premium</span> : null}{person.admin ? <span>{tx({ ru: "Администратор", en: "Administrator", kk: "Әкімші" })}</span> : null}</p> : null}
          </div>
          <div className="pf-deeds">
            <button type="button" className="press" onClick={() => openAccountPanel("profile")}><PencilLine aria-hidden />{tx({ ru: "Изменить", en: "Edit", kk: "Өзгерту" })}</button>
            <button type="button" className="press" onClick={() => openPersonCard(user.id)}><Eye aria-hidden />{tx({ ru: "Как видят другие", en: "How others see it", kk: "Басқалар қалай көреді" })}</button>
          </div>
        </section>
        <div className="pf-side">
          <div className="pf-pair">
            <section className="pf-plate" data-tour="place-bank">
              <button type="button" className="press pf-open" onClick={() => onPlace("bank")}>
                <span className="mm-mark"><Wallet aria-hidden /></span>
                <small>{tx({ ru: "Кошелёк", en: "Wallet", kk: "Әмиян" })}</small>
                <b className="tabular-nums">{balance === null ? "…" : fmtVub(balance)}</b>
              </button>
              <button type="button" className="press pf-top" onClick={() => setTopup(true)}><Plus aria-hidden />{tx({ ru: "Пополнить", en: "Top up", kk: "Толтыру" })}</button>
            </section>
            <button type="button" className="press pf-plate pf-open pf-shop" data-tour="place-shop" onClick={() => onPlace("shop")}>
              <span className="mm-mark"><ShoppingBag aria-hidden /></span>
              <b>{tx({ ru: "Магазин", en: "Shop", kk: "Дүкен" })}</b>
              <small>{tx({ ru: "Подписки, место, персонажи", en: "Plans, space, characters", kk: "Жазылым, орын, кейіпкерлер" })}</small>
            </button>
          </div>
          {pet ? (
            <button type="button" className="press pf-plate pf-pet" onClick={openPet}>
              <MyFace variant={isFaceVariant(pet.face) ? pet.face : "pebble"} mood={pet.mood === "sad" ? "oops" : pet.mood === "calm" ? "idle" : "happy"} size={60} />
              <span className="min-w-0 flex-1">
                <b>{pet.name || tx({ ru: "Мой вион", en: "My vion", kk: "Менің вионым" })}</b>
                <small>{pet.joy >= pet.good ? tx({ ru: "Доволен. Загляните к нему завтра", en: "Happy. Drop by again tomorrow", kk: "Көңілді. Ертең де келіңіз" }) : tx({ ru: "Ждёт заботы: покормите или погладьте", en: "Wants some care: feed or pet it", kk: "Қамқорлық күтеді: тамақтандырыңыз не сипаңыз" })}</small>
                <span className="pf-bar" role="progressbar" aria-label={tx({ ru: "Радость", en: "Joy", kk: "Қуаныш" })} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pet.joy}><i style={{ inlineSize: `${pet.joy}%` }} /></span>
              </span>
              <ChevronRight className="size-5 shrink-0 text-faint" aria-hidden />
            </button>
          ) : null}
          <section className="pf-plate pf-list">
            <Row icon={SlidersHorizontal} note={tx({ ru: "Уведомления, оформление, язык", en: "Notifications, appearance, language", kk: "Хабарландыру, көрініс, тіл" })} onClick={() => openAccountPanel("settings")}>{tx({ ru: "Настройки", en: "Settings", kk: "Баптаулар" })}</Row>
            <Row icon={Headphones} hue="amber" note={tx({ ru: "Помощь и обратная связь", en: "Help and feedback", kk: "Көмек және кері байланыс" })} onClick={() => openAccountPanel("support")}>{tx({ ru: "Поддержка", en: "Support", kk: "Қолдау" })}</Row>
            <Row icon={Info} hue="blue" fresh={release} note={tx({ ru: "Что нового, условия и конфиденциальность", en: "What is new, terms and privacy", kk: "Не жаңа, шарттар мен құпиялылық" })} onClick={() => openAccountPanel("about")}>{tx({ ru: "О проекте", en: "About", kk: "Жоба туралы" })}</Row>
            {admin ? <Row icon={Shield} hue="rose" onClick={() => onPlace("admin")}>{tx({ ru: "Админ-панель", en: "Admin panel", kk: "Әкімші панелі" })}</Row> : null}
          </section>
        </div>
      </div>
      <TopupSheet open={topup} returnTo="bank" onClose={() => setTopup(false)} onPaid={load} />
    </div>
  );
}

function Row({ icon: Icon, hue, note, fresh = false, onClick, children }: { icon: LucideIcon; hue?: string; note?: string; fresh?: boolean; onClick: () => void; children: ReactNode }) {
  const tx = useTx();
  return (
    <button type="button" className="press" data-hue={hue} onClick={onClick}>
      <span className="mm-mark"><Icon aria-hidden /></span>
      <span className="min-w-0 flex-1"><b>{children}</b>{note ? <small>{note}</small> : null}</span>
      {fresh ? <span className="pf-new">{tx({ ru: "Новое", en: "New", kk: "Жаңа" })}</span> : null}
      <ChevronRight className="size-5 shrink-0 text-faint" aria-hidden />
    </button>
  );
}
