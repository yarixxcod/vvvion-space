import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { CalendarDays, ChevronRight, Heart, MapPin, Plus, Shield, Sparkles, Trophy, UserRound } from "lucide-react";
import { toast } from "sonner";
import { CatalogArt } from "./catalog-art";
import { PersonFace } from "./person-face";
import { txNow, useLang, useTx } from "@/lib/lang";
import { countryName } from "@/lib/places/country-name";
import { getAchievements } from "@/lib/social/achievements";
import type { PublicPerson } from "@/lib/social/person-card";
import { formatProfileDate } from "@/lib/ui-format";
import "./person-head.css";

/** The person, their badges, what they told about themselves, the gifts. "children": the buttons under the name. */
export function PersonHead({ person, children, onGift, onGifts }: { person: PublicPerson; children?: ReactNode; /** Without it a gift cannot be sent from here. */ onGift?: () => void; onGifts?: () => void }) {
  const tx = useTx();
  const lang = useLang();
  const born = person.birthDate ? formatProfileDate(person.birthDate, lang, "long") : "";
  const place = [person.city, countryName(person.country, lang)].filter(Boolean).join(", ");
  const free = onGift ? Math.max(1, 3 - person.gifts.length) : 0;
  return (
    <div className="ph">
      <div className="ph-top">
        <PersonFace name={person.name} image={person.image} userId={person.id} size={120} pressable={false} />
        <h2>{person.name}</h2>
        {person.handle ? <p className="ph-at">@{person.handle}</p> : null}
        {person.admin || person.premium || person.care >= 7 ? <p className="ph-tags">
          {person.admin ? <span data-ink="cool"><Shield aria-hidden />{tx({ ru: "Администратор", en: "Administrator", kk: "Әкімші" })}</span> : null}
          {person.premium ? <span data-ink="gold"><Sparkles aria-hidden />Premium</span> : null}
          {person.care >= 7 ? <span><Heart fill="currentColor" aria-hidden />{person.care >= 30 ? tx({ ru: "Лучший друг виона", en: "Vion's best friend", kk: "Вионның ең жақсы досы" }) : tx({ ru: "Заботливый друг", en: "Caring friend", kk: "Қамқор дос" })}</span> : null}
        </p> : null}
      </div>
      {children ? <div className="ph-deeds">{children}</div> : null}
      <ul className="ph-facts">
        {place ? <li><MapPin aria-hidden /><b>{place}</b></li> : null}
        {born ? <li><CalendarDays aria-hidden /><span><b>{born}</b><small>{tx({ ru: "День рождения", en: "Birthday", kk: "Туған күні" })}</small></span></li> : null}
        <li><UserRound aria-hidden /><b>{tx({ ru: "В VVVion с", en: "In VVVion since", kk: "VVVion-да:" })} {formatProfileDate(person.joinedAt.slice(0, 10), lang, "long")}</b></li>
      </ul>
      <section>
        <div className="ph-gifts-head">
          <h3>{tx({ ru: "Подарки", en: "Gifts", kk: "Сыйлықтар" })}</h3>
          <span>{person.gifts.reduce((sum, gift) => sum + gift.count, 0)}</span>
          {onGifts && person.gifts.length ? <button type="button" className="press" onClick={onGifts}>{tx({ ru: "Все", en: "All", kk: "Бәрі" })}<ChevronRight className="size-4" aria-hidden /></button> : null}
        </div>
        {person.gifts.length || free ? <ul className="ph-gifts">
          {person.gifts.map((gift) => <li key={gift.sku}><div className="ph-gift">
            <CatalogArt kind="gifts" id={gift.sku.replace(/^gift:/, "")} className="aspect-square w-full rounded-2xl" sizes="120px" />
            <span title={gift.title}>{gift.title}{gift.count > 1 ? ` ×${gift.count}` : ""}</span>
          </div></li>)}
          {Array.from({ length: free }, (_, at) => <li key={at}><button type="button" className="press ph-place" aria-label={tx({ ru: "Подарить", en: "Send a gift", kk: "Сыйлау" })} aria-hidden={at > 0 || undefined} tabIndex={at ? -1 : undefined} onClick={onGift}><Plus className="size-6" aria-hidden />{at === 0 ? tx({ ru: "Подарить", en: "Send", kk: "Сыйлау" }) : null}</button></li>)}
        </ul> : <p className="px-1 text-sm text-muted">{tx({ ru: "Подарков пока нет", en: "No gifts yet", kk: "Сыйлықтар әлі жоқ" })}</p>}
      </section>
    </div>
  );
}

/** How many achievements are earned; opens the list. */
export function GoalCard({ onOpen }: { onOpen: () => void }) {
  const tx = useTx();
  const [count, setCount] = useState<{ done: number; total: number } | null>(null);
  useEffect(() => { void getAchievements().then((row) => setCount({ done: row.done, total: row.total }), () => undefined); }, []);
  if (!count?.total) return null;
  return (
    <button type="button" className="press ph-goal" onClick={onOpen}>
      <Trophy aria-hidden />
      <span>
        <span><b>{tx({ ru: "Достижения", en: "Achievements", kk: "Жетістіктер" })}</b><em>{count.done} / {count.total}</em><ChevronRight className="size-4 text-faint" aria-hidden /></span>
        <i aria-hidden style={{ "--part": `${Math.round((count.done / count.total) * 100)}%` } as CSSProperties} />
      </span>
    </button>
  );
}

/** There is no public page of a person: the name and the address of the site are shared. */
export async function sharePerson(person: { name: string; handle: string | null }) {
  const text = `${person.name}${person.handle ? ` (@${person.handle})` : ""}${txNow({ ru: " в VVVion", en: " in VVVion", kk: " VVVion-да" })}`;
  const url = window.location.origin;
  try {
    if (typeof navigator.share === "function") {
      await navigator.share({ title: "VVVion", text, url });
      return;
    }
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return;
  }
  await navigator.clipboard.writeText(`${text}\n${url}`).then(() => toast(txNow({ ru: "Скопировано", en: "Copied", kk: "Көшірілді" })), () => toast(url));
}
