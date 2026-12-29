import { searchLabel } from "./global-search";
import { sectionIcons } from "./section-icons";
import { PageLoader } from "./page-loader";
import { SectionBoundary } from "@/components/yaronetic/section-unavailable";
import { useSectionScroll } from "@/lib/section-scroll";
import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { createPortal } from "react-dom";
import { AudioLines, ChevronLeft, Clapperboard, FolderKanban, MoreHorizontal, Search, Shield } from "lucide-react";
import { useReducedMotion } from "motion/react";
import { AuthForm } from "@/components/yaronetic/auth-form";
import { Bank } from "@/components/yaronetic/bank";
import { Shop } from "@/components/yaronetic/shop";
import { AdminPanel } from "@/components/yaronetic/admin-panel";
import { Disk } from "@/components/yaronetic/disk";
import { Feed } from "@/components/yaronetic/feed";
import { Library } from "@/components/yaronetic/library";
import { Messenger } from "@/components/yaronetic/messenger";
import { Services } from "@/components/yaronetic/services";
import { AppsDesk } from "@/components/yaronetic/apps-desk";
import { UserButton } from "@/lib/auth/gates";
import { Wordmark } from "@/components/yaronetic/wordmark";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { getAccess, type Access } from "@/lib/social/admin";
import { type CircleTab } from "@/lib/places";
import { serviceView } from "@/lib/service-view";
import { readJump } from "@/lib/jump";
import { ui, type UiKey } from "@/lib/i18n";
import { useLang, useTx } from "@/lib/lang";
import { cn } from "@/lib/utils";
import { haptic } from "@/lib/haptic";
import { useNativeAct, useNativeBars, type NativeAct } from "@/lib/native-bars";
import "./bars.css";
import { useGestureSurface, pushBackLayer } from "@/lib/app-back";
import { useSwipe } from "@/lib/gestures/use-swipe";

export type { CircleTab };

function CircleGate({
  onClose,
  onComplete,
  backToApps = false,
}: {
  onClose?: () => void;
  onComplete?: () => void;
  backToApps?: boolean;
}) {
  const tx = useTx();
  const lead = useRef<HTMLParagraphElement>(null);
  useEffect(() => { lead.current?.focus(); }, []);
  const backLabel = backToApps
    ? tx({ ru: "Назад к приложениям", en: "Back to apps", kk: "Қолданбаларға оралу" })
    : tx({ ru: "Вернуться в чат", en: "Back to chat", kk: "Чатқа оралу" });
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <header className="flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-x-3 border-b border-line px-3 pt-[env(safe-area-inset-top)] sm:px-5">
        {onClose ? (
          <button type="button" className="press inline-flex min-h-11 items-center gap-1.5 rounded-xl px-2 text-sm font-medium hover:bg-subtle" data-site-nav="home" onClick={onClose}>
            <ChevronLeft className="size-4 shrink-0" aria-hidden="true" />
            {backLabel}
          </button>
        ) : null}
        <Wordmark />
      </header>
      <section className="mx-auto w-full max-w-md px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-6 sm:pt-6">
        <p ref={lead} tabIndex={-1} className="mb-3 text-sm text-muted">
          {tx({ ru: "Войдите или создайте аккаунт, чтобы открыть Круг.", en: "Sign in or create an account to open Circle.", kk: "Шеңберді ашу үшін кіріңіз немесе аккаунт тіркеңіз." })}
        </p>
        <AuthForm onComplete={onComplete} />
      </section>
    </div>
  );
}

export function Circle({
  onClose,
  onSearch,
  tab: initialTab = "chat",
  onTab,
  theme = "dark",
  onTheme,
  unread = 0,
  roomId = null,
  svc = null,
  eventId = null,
}: {
  onClose?: () => void;
  onSearch?: () => void;
  tab?: CircleTab;
  onTab?: (tab: CircleTab) => void;
  theme?: "dark" | "light";
  onTheme?: (theme: "dark" | "light") => void;
  unread?: number;
  roomId?: string | null;
  svc?: string | null;
  eventId?: string | null;
}) {
  const { user, isPending } = useCurrentUserState();
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);

  if (!ready || isPending) return <PageLoader />;

  if (!user && initialTab !== "apps") {
    return <CircleGate onClose={onClose} />;
  }

  return <Home onClose={onClose} onSearch={onSearch} initialTab={initialTab} onTab={onTab} theme={theme} onTheme={onTheme} unread={unread} roomId={roomId} svc={svc} eventId={eventId} />;
}

function Home({
  onClose,
  onSearch,
  initialTab,
  onTab,
  theme,
  onTheme,
  unread,
  roomId,
  svc,
  eventId,
}: {
  onClose?: () => void;
  onSearch?: () => void;
  initialTab: CircleTab;
  onTab?: (tab: CircleTab) => void;
  theme: "dark" | "light";
  onTheme?: (theme: "dark" | "light") => void;
  unread: number;
  roomId?: string | null;
  svc?: string | null;
  eventId?: string | null;
}) {
  const lang = useLang();
  const tx = useTx();
  const guest = !useCurrentUserState().user;
  const [tab, setTab] = useState<CircleTab>(initialTab);
  const owner = useCurrentUserState().user?.id || "guest";
  const paneRef = useSectionScroll(tab, owner);
  const [access, setAccess] = useState<Access | null>(null);
  const [more, setMore] = useState(false);
  const [guidedMore, setGuidedMore] = useState(false);
  const [askAuth, setAskAuth] = useState(false);
  useEffect(() => {
    if (!askAuth || !guest) return;
    return pushBackLayer(() => setAskAuth(false));
  }, [askAuth, guest]);
  const [keys, setKeys] = useState(false);
  const [nested, setNested] = useState(false);
  const [threadOpen, setThreadOpen] = useState(Boolean(roomId));
  const inThread = tab === "chat" && threadOpen;
  const [calendarWide, setCalendarWide] = useState(false);
  const armed = useRef(0);
  const tabsRef = useRef<HTMLDivElement>(null);
  const mobileNavRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = mobileNavRef.current;
    if (!nav) return;
    const root = document.documentElement;
    const update = () => {
      const box = nav.getBoundingClientRect();
      // The menu floats over the page: everything above it counts from its upper edge.
      const taken = box.height > 0 ? Math.ceil(window.innerHeight - box.top) : 0;
      if (taken > 0) { root.style.setProperty("--player-bottom", `calc(${taken}px + .5rem)`); root.style.setProperty("--nav-room", `calc(${taken}px + .75rem)`); }
      else { root.style.removeProperty("--player-bottom"); root.style.removeProperty("--nav-room"); }
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(nav);
    window.addEventListener("resize", update);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", update);
      root.style.removeProperty("--player-bottom");
      root.style.removeProperty("--nav-room");
    };
  }, [nested, inThread]);

  useEffect(() => {
    const sync = () => {
      const want = document.documentElement.dataset.tour === "more";
      const narrow = window.matchMedia("(max-width: 767px)").matches;
      setGuidedMore(want && narrow);
      setMore(want && narrow);
    };
    sync();
    const narrow = window.matchMedia("(max-width: 767px)");
    const onResize = () => { if (document.documentElement.dataset.tour) sync(); };
    window.addEventListener("vv-circle-more", sync);
    narrow.addEventListener("change", onResize);
    return () => {
      window.removeEventListener("vv-circle-more", sync);
      narrow.removeEventListener("change", onResize);
    };
  }, [tab]);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  function pick(next: CircleTab, fromUser = false) {
    if (guest && next !== "apps") {
      setAskAuth(true);
      return;
    }
    if (fromUser && next !== tab) haptic("selection");
    setTab(next);
    onTab?.(next);
  }

  useEffect(() => {
    const onTab = (event: Event) => {
      const next = (event as CustomEvent<CircleTab>).detail;
      if (next) pick(next, true);
    };
    const onNested = (event: Event) => setNested(Boolean((event as CustomEvent<boolean>).detail));
    window.addEventListener("vv-circle-tab", onTab);
    window.addEventListener("vv-circle-nested", onNested);
    return () => {
      window.removeEventListener("vv-circle-tab", onTab);
      window.removeEventListener("vv-circle-nested", onNested);
    };
  }, [tab]);

  useEffect(() => {
    const node = tabsRef.current?.querySelector<HTMLElement>("[aria-selected='true']");
    node?.scrollIntoView({ inline: "center", block: "nearest" });
  }, [tab]);

  useEffect(() => {
    const order: CircleTab[] = ["chat", "feed", "play", "services", "disk", "bank", "shop", "apps"];
    const jump: Record<string, CircleTab> = { m: "chat", f: "feed", p: "play", s: "services", d: "disk", b: "bank", h: "shop", a: "apps" };
    const onKey = (event: KeyboardEvent) => {
      if (event.isComposing || event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      const typing = !!target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable);
      if (event.key === "?" && !typing) {
        event.preventDefault();
        setKeys(true);
        return;
      }
      if ((event.key === "[" || event.key === "]") && !typing && !event.metaKey && !event.ctrlKey) {
        event.preventDefault();
        const at = Math.max(0, order.indexOf(tab));
        const next = order[at + (event.key === "]" ? 1 : -1)];
        if (next) pick(next, true);
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.altKey && (event.key === "ArrowLeft" || event.key === "ArrowRight") && !typing) {
        event.preventDefault();
        const at = Math.max(0, order.indexOf(tab));
        const next = order[at + (event.key === "ArrowRight" ? 1 : -1)];
        if (next) pick(next, true);
        return;
      }
      if (typing) {
        if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && target?.id === "feed-composer") {
          event.preventDefault();
          target.closest("form")?.requestSubmit();
        }
        return;
      }
      if (event.key === "g" && !event.metaKey && !event.ctrlKey) {
        armed.current = performance.now();
        return;
      }
      if (armed.current && performance.now() - armed.current < 800 && jump[event.key]) {
        event.preventDefault();
        armed.current = 0;
        pick(jump[event.key], true);
        return;
      }
      armed.current = 0;
      if (event.key === "/" ) {
        event.preventDefault();
        const input = document.getElementById("circle-people") || document.getElementById("shelf-search");
        if (input) input.focus();
        else onSearch?.();
        return;
      }
      if (event.key === "n" && tab === "feed") {
        event.preventDefault();
        const composer = document.getElementById("feed-composer");
        if (composer) composer.focus();
        else document.querySelector<HTMLButtonElement>("[data-circle-feed-write]")?.click();
        return;
      }
      if ((event.key === "j" || event.key === "k") && tab === "feed") {
        const posts = [...document.querySelectorAll<HTMLElement>(".feed-post")];
        if (!posts.length) return;
        event.preventDefault();
        const current = document.activeElement as HTMLElement | null;
        const at = posts.indexOf(current && posts.includes(current) ? current : posts[0]);
        const next = posts[Math.min(posts.length - 1, Math.max(0, at + (event.key === "j" ? 1 : -1)))] ?? posts[0];
        next.focus();
        next.scrollIntoView({ block: "nearest" });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [tab, onSearch]);

  useEffect(() => {
    function go() {
      const jump = readJump();
      if (!jump) return;
      if (jump.book || jump.video || jump.view) pick("play");
      else if (jump.post) pick("feed");
    }
    go();
    window.addEventListener("vvvion-jump", go);
    return () => window.removeEventListener("vvvion-jump", go);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void getAccess()
      .then((row) => {
        if (!cancelled) setAccess(row);
      })
      .catch(() => {
        if (!cancelled) setAccess({ role: "member", banned: false });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const admin = access?.role === "admin";
  const banned = access?.banned === true;
  const titleKey: UiKey =
    tab === "admin" ? "admin" : tab === "feed" ? "feed" : tab === "play" ? "play" : tab === "services" ? "services" : tab === "disk" ? "disk" : tab === "bank" ? "bank" : tab === "shop" ? "shop" : tab === "apps" ? "apps" : "messages";
  const title = tab === "play" ? tx({ ru: "Досуг", en: "Leisure", kk: "Демалыс" }) : ui(lang, titleKey);
  const order: CircleTab[] = ["chat", "feed", "play", "services", "disk", "bank", "shop", "apps"];
  const column =
    tab === "feed" ? "max-w-3xl" : tab === "bank" || tab === "apps" ? "max-w-6xl" : tab === "shop" ? "max-w-[64rem]" : tab === "disk" ? "max-w-[45rem]" : tab === "services" ? (calendarWide ? "max-w-[80rem]" : "max-w-[60rem]") : tab === "play" ? "max-w-[60rem]" : "max-w-none";
  const inService = tab === "services" && (nested || Boolean(serviceView(svc)));
  const moreLabel = tx({ ru: "Ещё", en: "More", kk: "Тағы" });
  const mainTabs: CircleTab[] = ["chat", "feed", "play", "services"];
  const moreTabs: CircleTab[] = ["disk", "bank", "shop", "apps"];
  const groups = { ai: tx({ ru: "ИИ", en: "AI", kk: "ЖИ" }), people: tx({ ru: "Люди", en: "People", kk: "Адамдар" }), tools: tx({ ru: "Досуг и инструменты", en: "Leisure and tools", kk: "Демалыс пен құралдар" }) };

  useNativeBars({ tabs: inService || inThread ? "" : "circle", tab, title, head: !inThread, back: inService ? "service" : onClose ? "home" : "", unread, admin, over: true });
  useNativeAct(useCallback((name: NativeAct, value: string) => {
    if (name === "tab") { if (value === tab) scrollTop(); else pick(value as CircleTab, true); }
    else if (name === "back") { if (inService) window.dispatchEvent(new Event("vv-service-back")); else onClose?.(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- "pick" only reads the values listed here
  }, [inService, onClose, tab]));

  function scrollTop() {
    document.querySelector("[data-circle-pane] .overflow-y-auto")?.scrollTo({ top: 0 });
  }

  // Apps are available to guests. Replace their view temporarily when another tab
  // needs an account so the existing Circle dialog remains the only modal layer.
  if (guest && askAuth) {
    return <CircleGate backToApps onClose={() => setAskAuth(false)} onComplete={() => setAskAuth(false)} />;
  }

  return (
    <div className="flex h-full min-h-0 bg-bg">
      <nav className="hidden w-52 shrink-0 flex-col border-r border-line bg-elev lg:flex xl:w-60" aria-label={ui(lang, "circle")} data-site-nav="sections" data-tour="sections-nav">
        <div className="p-3">
          {onClose ? <ToChat onClick={onClose} wide /> : null}
        </div>
        <div className="flex flex-col gap-1 px-2">
          <RailLabel>{groups.ai}</RailLabel>
          <WorkLinks className="press flex h-10 items-center gap-2 rounded-xl px-3 text-sm text-muted hover:bg-subtle" iconClass="size-4" />
        </div>
        <div role="tablist" aria-orientation="vertical" aria-label={ui(lang, "circle")} className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-2"
          onKeyDown={(event) => onTabKey(event, order, tab, (id) => pick(id, true), true)}>
          {order.map((id) => <Fragment key={id}>
            {id === "chat" ? <RailLabel>{groups.people}</RailLabel> : id === "play" ? <RailLabel>{groups.tools}</RailLabel> : null}
            <RailTab id={id} active={tab === id} label={ui(lang, id === "chat" ? "messages" : id)} unread={id === "chat" ? unread : 0} onClick={() => pick(id, true)} />
          </Fragment>)}
        </div>
        <div className="flex items-center gap-2 p-3">
          <UserButton compact onTheme={onTheme ? () => onTheme(theme === "dark" ? "light" : "dark") : undefined} theme={theme} />
          {admin ? <button type="button" className="press inline-flex min-h-11 flex-1 items-center gap-2 rounded-xl px-3 text-sm text-muted hover:bg-subtle" aria-current={tab === "admin" ? "page" : undefined} onClick={() => pick("admin", true)}><Shield className="size-4" aria-hidden="true" />{ui(lang, "admin")}</button> : null}
        </div>
      </nav>
      <div className="circle-column relative flex min-w-0 flex-1 flex-col" data-nav={inService || inThread ? undefined : ""}>
        <header data-site-bar data-off={inThread ? "" : undefined} className="isles shrink-0">
          {onClose ? (
            <button type="button" className="press isle isle--narrow" aria-label={inService ? ui(lang, "services") : ui(lang, "toChat")} data-site-nav="home" onClick={() => {
              if (inService) {
                window.dispatchEvent(new Event("vv-service-back"));
                return;
              }
              onClose();
            }}>
              <ChevronLeft strokeWidth={2.25} aria-hidden="true" />
            </button>
          ) : null}
          <h1 className="isle isle--title font-serif"><span>{title}</span></h1>
          <span className="isles-gap" />
          {onSearch ? <button type="button" aria-label={searchLabel(lang)} title={searchLabel(lang)}
            aria-haspopup="dialog" onClick={onSearch}
            className="press isle">
            <Search aria-hidden="true" />
          </button> : null}
          <span className="isle--face isle--narrow">
            <UserButton compact onTheme={onTheme ? () => onTheme(theme === "dark" ? "light" : "dark") : undefined} theme={theme} />
          </span>
        </header>
        <div ref={tabsRef} role="tablist" aria-label={ui(lang, "circle")} data-site-nav="sections" data-tour="sections-nav" className={cn("snap-row hidden shrink-0 gap-1 px-3 py-2 lg:hidden", !inThread && "md:flex")} onKeyDown={(event) => onTabKey(event, order, tab, (id) => pick(id, true))}>
          {order.map((id) => (
            <TabButton key={id} tour={`place-${id}`} active={tab === id} onClick={() => { if (tab === id) scrollTop(); else pick(id, true); }}>
              <TabIcon id={id} />
              {ui(lang, id === "chat" ? "messages" : id)}
              {id === "chat" ? <UnreadBadge count={unread} /> : null}
            </TabButton>
          ))}
        </div>
        <SectionSwipe tabs={order} active={order.includes(tab) ? tab : "chat"} paused={inService || inThread} onChange={(id) => pick(id, true)}>
          <div ref={paneRef} id="circle-panel" role="tabpanel" aria-label={title} data-circle-pane className={cn("mx-auto flex h-full min-h-0 w-full flex-col pb-[var(--player-dock,0px)]", column)}>
            <SectionBoundary key={tab}>
            {banned ? (
              <p className="p-4 text-sm text-danger">{ui(lang, "banned")}</p>
            ) : tab === "admin" && admin ? (
              <AdminPanel />
            ) : tab === "feed" ? (
              <Feed />
            ) : tab === "play" ? (
              <Library />
            ) : tab === "services" ? (
              <Services initial={serviceView(svc) ?? null} eventId={eventId || undefined} onWide={setCalendarWide} onNested={setNested} />
            ) : tab === "disk" ? (
              <Disk />
            ) : tab === "bank" ? (
              <Bank />
            ) : tab === "shop" ? (
              <Shop />
            ) : tab === "apps" ? (
              <AppsDesk />
            ) : (
              <Messenger openRoom={tab === "chat" ? roomId : null} onThreadOpen={setThreadOpen} />
            )}
            </SectionBoundary>
          </div>
        </SectionSwipe>
        <nav ref={mobileNavRef} data-site-nav="sections" data-site-bar data-off={inService || inThread ? "" : undefined} className="circle-nav bar-isle" aria-label={ui(lang, "circle")}>
          {mainTabs.map((id) => (
            <button
              key={id}
              type="button"
              className="circle-nav-item"
              data-tour={`place-${id}`}
              aria-current={tab === id ? "page" : undefined}
              onClick={() => {
                if (tab === id) scrollTop();
                else pick(id, true);
              }}
            >
              <span className="circle-nav-tile">
                <span className="relative">
                  <TabIcon id={id} big />
                  {id === "chat" ? <UnreadBadge count={unread} className="absolute -top-1 -end-2" /> : null}
                </span>
                <span className="max-w-full truncate">{id === "play" ? tx({ ru: "Досуг", en: "Leisure", kk: "Демалыс" }) : id === "chat" ? tx({ ru: "Чаты", en: "Chats", kk: "Чаттар" }) : ui(lang, id)}</span>
              </span>
            </button>
          ))}
          <button
            type="button"
            className="circle-nav-item"
            aria-current={moreTabs.includes(tab) || tab === "admin" ? "page" : undefined}
            data-tour="place-more"
            aria-expanded={more}
            onClick={() => {
              if (moreTabs.includes(tab)) scrollTop();
              setMore(true);
            }}
          >
            <span className="circle-nav-tile">
              <MoreHorizontal aria-hidden="true" />
              <span className="max-w-full truncate">{moreLabel}</span>
            </span>
          </button>
        </nav>
      </div>
      {more ? <MoreSheet guided={guidedMore} title={moreLabel} onClose={() => setMore(false)}>
        {guidedMore ? null : <p className="px-3 pb-1 text-xs text-muted">{groups.tools}</p>}
        {moreTabs.map((id) => (
          <button key={id} type="button" data-tour={`place-${id}`} className="press flex min-h-12 w-full items-center gap-2 rounded-2xl px-3 text-left text-base" onClick={() => { setMore(false); pick(id, true); }}>
            <TabIcon id={id} />
            {ui(lang, id)}
          </button>
        ))}
        {guidedMore ? null : <>
          <p className="mt-2 px-3 pb-1 text-xs text-muted">{groups.ai}</p>
          <WorkLinks className="press flex min-h-12 w-full items-center gap-2 rounded-2xl px-3 text-base" iconClass="size-4" />
          {admin ? <button type="button" className="press mt-2 flex min-h-12 w-full items-center gap-2 rounded-2xl px-3 text-left text-base" onClick={() => { setMore(false); pick("admin", true); }}><Shield className="size-4" aria-hidden="true" />{ui(lang, "admin")}</button> : null}
        </>}
      </MoreSheet> : null}
      {keys ? <MoreSheet title={tx({ ru: "Клавиши", en: "Keyboard shortcuts", kk: "Перне тіркесімдері" })} onClose={() => setKeys(false)}>
        <p className="px-3 py-2 text-sm text-muted">{tx({ ru: "Esc: закрыть окно. [ ]: раздел. g, затем m f p s d b h a: перейти. /: поиск. n: новая запись. j k: записи.", en: "Esc: close the dialog. [ ]: switch tabs. g then m f p s d b h a: go to a tab. /: search. n: new post. j k: browse posts.", kk: "Esc: терезені жабу. [ ]: бөлім ауыстыру. g, содан кейін m f p s d b h a: бөлімге өту. /: іздеу. n: жаңа жазба. j k: жазбаларды қарау." })}</p>
      </MoreSheet> : null}
    </div>
  );
}

function TabIcon({ id, big = false }: { id: CircleTab; big?: boolean }) {
  const Icon = sectionIcons[id];
  return <Icon className={big ? "size-6" : "size-4"} aria-hidden="true" />;
}

function UnreadBadge({ count, className }: { count: number; className?: string }) {
  const tx = useTx();
  if (count <= 0) return null;
  return <span
    className={cn("inline-grid min-h-4 min-w-4 shrink-0 place-items-center rounded-full bg-accent px-0.5 text-[10px] font-medium tabular-nums leading-none text-accent-fg", className)}
    aria-label={tx({ ru: "Непрочитанных", en: "Unread", kk: "Оқылмаған" }) + ": " + count}
  >{count > 99 ? "99+" : count}</span>;
}

function RailLabel({ children }: { children: ReactNode }) {
  return <p role="presentation" className="px-3 pt-3 pb-1 text-xs font-medium text-faint first:pt-0">{children}</p>;
}

/** The work places of the AI: the chat itself has its own button. */
function WorkLinks({ className, iconClass }: { className: string; iconClass: string }) {
  const lang = useLang();
  return <>{([["/projects", FolderKanban, WORK[lang]], ["/studio", Clapperboard, "Video Studio"]] as const).map(([to, Icon, label]) =>
    <Link key={to} to={to as "/"} search={lang === "ru" ? {} : { lang }} className={className}><Icon className={iconClass} aria-hidden="true" />{label}</Link>)}
    <Link to="/" search={{ ...(lang === "ru" ? {} : { lang }), place: "services", svc: "voice" }} className={className}><AudioLines className={iconClass} aria-hidden="true" />Voice Studio</Link></>;
}
const WORK = { ru: "Проекты", en: "Projects", kk: "Жобалар" };

function RailTab({ id, active, label, unread = 0, onClick }: { id: CircleTab; active: boolean; label: string; unread?: number; onClick: () => void }) {
  return (
    <button type="button" role="tab" tabIndex={active ? 0 : -1} aria-selected={active} aria-controls="circle-panel" data-tour={`place-${id}`} className={cn("circle-tab press flex h-10 items-center gap-2 rounded-xl px-3 text-left text-sm", active ? "bg-subtle text-fg" : "text-muted")} onClick={onClick}>
      <TabIcon id={id} />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <UnreadBadge count={unread} />
    </button>
  );
}

function ToChat({ onClick, wide = false }: { onClick: () => void; wide?: boolean }) {
  const lang = useLang();
  return (
    <button type="button" className={cn("press inline-flex h-11 items-center gap-1.5 rounded-2xl border border-line px-3 text-sm font-medium text-muted hover:bg-subtle", wide && "w-full")} aria-label={ui(lang, "toChat")} data-site-nav="home" onClick={onClick}>
      <ChevronLeft className="size-4 shrink-0" strokeWidth={2.25} aria-hidden="true" />
      <span className="leading-none">{ui(lang, "toChat")}</span>
    </button>
  );
}

function TabButton({ active, onClick, tour, children }: { active: boolean; onClick: () => void; tour?: string; children: ReactNode }) {
  return (
    <button type="button" role="tab" tabIndex={active ? 0 : -1} aria-selected={active} aria-controls="circle-panel" data-tour={tour} onClick={onClick} className={cn("circle-tab press inline-flex h-10 shrink-0 snap-start items-center gap-2 rounded-xl px-3 text-sm whitespace-nowrap", active ? "bg-subtle text-fg" : "text-muted")}>
      {children}
    </button>
  );
}

function onTabKey(event: React.KeyboardEvent<HTMLDivElement>, order: CircleTab[], tab: CircleTab, pick: (id: CircleTab) => void, vertical = false) {
  const nextKey = vertical ? "ArrowDown" : "ArrowRight";
  const previousKey = vertical ? "ArrowUp" : "ArrowLeft";
  if (event.key !== nextKey && event.key !== previousKey && event.key !== "Home" && event.key !== "End") return;
  event.preventDefault();
  const at = Math.max(0, order.indexOf(tab));
  const direction = !vertical && getComputedStyle(event.currentTarget).direction === "rtl" ? -1 : 1;
  const index = event.key === "Home" ? 0 : event.key === "End" ? order.length - 1
    : (at + order.length + (event.key === nextKey ? direction : -direction)) % order.length;
  const next = order[index];
  if (!next) return;
  event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[index]?.focus();
  pick(next);
}

function SectionSwipe({ tabs, active, paused, onChange, children }: { tabs: CircleTab[]; active: CircleTab; paused?: boolean; onChange: (tab: CircleTab) => void; children: ReactNode }) {
  const enabled = useGestureSurface() && !paused;
  const reduce = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const idx = Math.max(0, tabs.indexOf(active));
  function reset() {
    if (!ref.current) return;
    ref.current.style.transform = "";
    ref.current.style.opacity = "";
  }
  const swipe = useSwipe({
    enabled,
    minX: 24,
    ignore: ".snap-row,.scroll-x,pre,.code-frame,[data-no-swipe],input,textarea,video,iframe,.circle-nav",
    onMove(dx) {
      const edge = (dx > 0 && idx === 0) || (dx < 0 && idx === tabs.length - 1);
      const x = edge ? dx / 4 : Math.max(-24, Math.min(24, dx / 3));
      if (reduce || !ref.current) return;
      ref.current.style.transform = `translateX(${x}px)`;
      ref.current.style.opacity = String(1 - Math.min(Math.abs(x) / 160, 0.3));
    },
    commit: (dx, velocity) => Math.abs(dx) > window.innerWidth * 0.35 || Math.abs(velocity) > 0.5,
    onCommit(dir) {
      reset();
      const next = tabs[idx - dir];
      if (next) onChange(next);
    },
    onCancel: reset,
  });
  return (
    <div ref={ref} {...swipe} className="min-h-0 flex-1 overflow-hidden" style={{ ...swipe.style, transition: reduce ? undefined : "transform .16s, opacity .16s" }}>
      {children}
    </div>
  );
}

function MoreSheet({ title, onClose, children, guided = false }: { title: string; onClose: () => void; children: ReactNode; guided?: boolean }) {
  const [node, setNode] = useState<HTMLElement | null>(null);
  const closeRef = useRef(onClose);
  const dialogRef = useRef<HTMLDivElement>(null);
  closeRef.current = onClose;
  useEffect(() => setNode(document.body), []);
  useEffect(() => {
    if (!node || guided) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialogRef.current?.focus();
    return () => previous?.focus();
  }, [node, guided]);
  useEffect(() => guided ? undefined : pushBackLayer(() => closeRef.current()), [guided]);
  if (!node) return null;
  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-end vv-sheet-scrim sm:items-center sm:justify-center sm:p-4" onClick={onClose}>
      <div ref={dialogRef} tabIndex={-1} role={guided ? "presentation" : "dialog"} aria-modal={guided ? undefined : true} aria-hidden={guided || undefined} aria-label={guided ? undefined : title} onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); onClose(); } }} className="vv-sheet w-full px-3 pt-3 sm:max-w-md" onClick={(event) => event.stopPropagation()}>
        <p className="px-2 pb-2 text-center text-xs text-faint">{title}</p>
        {children}
      </div>
    </div>,
    node,
  );
}
