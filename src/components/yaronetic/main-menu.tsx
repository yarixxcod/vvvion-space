import type { MouseEvent, Ref } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { askSearch } from "@/lib/ask-search";
import { ChevronLeft, Compass, MessageCircle, MessagesSquare, Newspaper, Search, UserRound } from "lucide-react";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { haptic } from "@/lib/haptic";
import { useLang, useTx } from "@/lib/lang";
import { useNativeBars } from "@/lib/native-bars";
import { menuOf, type CircleTab, type MenuPlace } from "@/lib/places";
import { cn } from "@/lib/utils";
import { searchLabel } from "./global-search";
import { useCircleUnread } from "./use-circle-unread";
import "./bars.css";
import "./main-menu.css";

/** The five places of the only menu, in the order of the app: below on a phone, at the left edge on everything wider. */
const PLACES = [
  { id: "ai", icon: MessagesSquare, label: { ru: "ИИ", en: "AI", kk: "ЖИ" } },
  { id: "chat", icon: MessageCircle, label: { ru: "Чаты", en: "Chats", kk: "Чаттар" } },
  { id: "feed", icon: Newspaper, label: { ru: "Лента", en: "Feed", kk: "Таспа" } },
  { id: "services", icon: Compass, label: { ru: "Сервисы", en: "Services", kk: "Қызметтер" } },
  { id: "profile", icon: UserRound, label: { ru: "Профиль", en: "Profile", kk: "Профиль" } },
] as const satisfies readonly { id: MenuPlace; icon: unknown; label: unknown }[];
const NAME = { ru: "Главное меню", en: "Main menu", kk: "Басты мәзір" };

type Common = { active: MenuPlace; unread?: number; /** Without it the places are ordinary links: a page outside the app itself. */ onPick?: (id: MenuPlace) => void };
const plain = (event: MouseEvent) => event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;

function Items({ active, unread = 0, onPick }: Common) {
  const lang = useLang();
  const tx = useTx();
  return <>{PLACES.map(({ id, icon: Icon, label }) => (
    <Link key={id} to="/" search={{ ...(lang === "ru" ? {} : { lang }), ...(id === "ai" ? {} : { place: id }) }} className="mm-item" data-tour={`place-${id}`}
      activeOptions={{ exact: true, includeSearch: true }} aria-current={id === active ? "page" : undefined}
      onClick={(event) => {
        if (!plain(event)) return;
        if (id !== active) haptic("selection");
        if (onPick) { event.preventDefault(); onPick(id); }
      }}>
      <span className="mm-tile">
        <span className="mm-icon"><Icon aria-hidden="true" />{id === "chat" && unread > 0 ? <span className="mm-count" aria-label={`${tx({ ru: "Непрочитанных", en: "Unread", kk: "Оқылмаған" })}: ${unread}`}>{unread > 99 ? "99+" : unread}</span> : null}</span>
        <span className="mm-name">{label[lang]}</span>
      </span>
    </Link>
  ))}</>;
}

export function MainRail({ onSearch, fixed = false, ...rest }: Common & { onSearch?: () => void; /** A page without a row of its own for it. */ fixed?: boolean }) {
  const lang = useLang();
  return (
    <nav className={cn("mm-rail", fixed && "mm-rail--fixed")} aria-label={NAME[lang]} data-site-nav="sections">
      {onSearch ? <button type="button" className="press isle" aria-label={searchLabel(lang)} title={searchLabel(lang)} aria-haspopup="dialog" onClick={onSearch}><Search aria-hidden="true" /></button> : null}
      <Items {...rest} />
    </nav>
  );
}

export function MainBar({ className, off, ref, ...rest }: Common & { className?: string; off?: boolean; ref?: Ref<HTMLElement> }) {
  const lang = useLang();
  return <nav ref={ref} data-site-bar data-site-nav="sections" data-off={off ? "" : undefined} className={cn("mm-bar bar-isle", className)} aria-label={NAME[lang]}><Items {...rest} /></nav>;
}

const WORK = {
  projects: { ru: "Проекты", en: "Projects", kk: "Жобалар" },
  studio: { ru: "Video Studio", en: "Video Studio", kk: "Video Studio" },
  disk: { ru: "Хранилище", en: "Storage", kk: "Қойма" },
} as const;

/** The menu of a page that stands beside the app: Projects, Forge, Video Studio, Storage. */
export function WorkMenu({ section, inside }: { section: keyof typeof WORK; /** A screen inside the section, such as Forge in Projects. */ inside?: string }) {
  const lang = useLang();
  const { user, isPending } = useCurrentUserState();
  const unread = useCircleUnread(!isPending && user && !user.isDevFallback ? user.id : null, false);
  useNativeBars({ tabs: "work", tab: section, title: inside || WORK[section][lang], head: false, back: "", unread: 0 });
  const navigate = useNavigate();
  const search = () => { askSearch(); void navigate({ to: "/", search: { ...(lang === "ru" ? {} : { lang }), app: true } }); };
  return <><MainRail fixed active="services" unread={unread} onSearch={search} /><MainBar className="wd" active="services" unread={unread} /></>;
}

/** The same menu beside a section opened by its own address, such as /c/feed. */
export function PlaceRail({ place }: { place: CircleTab }) {
  const lang = useLang();
  const { user, isPending } = useCurrentUserState();
  const unread = useCircleUnread(!isPending && user && !user.isDevFallback ? user.id : null, true);
  const navigate = useNavigate();
  return <MainRail active={menuOf(place)} unread={unread} onSearch={() => { askSearch(); void navigate({ to: "/", search: { ...(lang === "ru" ? {} : { lang }), app: true } }); }} />;
}

/** One step up from such a page: they all live in Services. */
export function WorkBack() {
  const lang = useLang();
  const tx = useTx();
  return <Link to="/" search={{ ...(lang === "ru" ? {} : { lang }), place: "services" }} className="press isle mm-back" aria-label={tx({ ru: "Назад в Сервисы", en: "Back to Services", kk: "Қызметтерге оралу" })}><ChevronLeft strokeWidth={2.25} aria-hidden="true" /></Link>;
}
