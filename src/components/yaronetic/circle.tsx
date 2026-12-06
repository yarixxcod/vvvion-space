import { searchLabel } from "./global-search";
import { SectionBoundary } from "@/components/yaronetic/section-unavailable";
import { useSectionScroll } from "@/lib/section-scroll";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { BookOpen, ChevronLeft, Compass, HardDrive, Landmark, MessageCircle, MonitorSmartphone, Moon, MoreHorizontal, Newspaper, Search, Shield, ShoppingBag, Sun } from "lucide-react";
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
  roomId?: string | null;
  svc?: string | null;
  eventId?: string | null;
}) {
  const { user, isPending } = useCurrentUserState();
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);

  if (!ready || isPending) {
    return (
      <div className="flex h-full flex-col gap-3 p-4">
        <div className="h-6 w-24 rounded-lg bg-subtle" />
        <div className="h-24 rounded-2xl bg-subtle" />
        <div className="h-24 rounded-2xl bg-subtle" />
      </div>
    );
  }

  if (!user && initialTab !== "apps") {
    return <CircleGate onClose={onClose} />;
  }

  return <Home onClose={onClose} onSearch={onSearch} initialTab={initialTab} onTab={onTab} theme={theme} onTheme={onTheme} roomId={roomId} svc={svc} eventId={eventId} />;
}

function Home({
  onClose,
  onSearch,
  initialTab,
  onTab,
  theme,
  onTheme,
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
  roomId?: string | null;
  svc?: string | null;
  eventId?: string | null;
}) {
  const lang = useLang();
  const guest = !useCurrentUserState().user;
  const [tab, setTab] = useState<CircleTab>(initialTab);
  const owner = useCurrentUserState().user?.id || "guest";
  const paneRef = useSectionScroll(tab, owner);
  const [access, setAccess] = useState<Access | null>(null);
  const [more, setMore] = useState(false);
  const [askAuth, setAskAuth] = useState(false);
  useEffect(() => {
    if (!askAuth || !guest) return;
    return pushBackLayer(() => setAskAuth(false));
  }, [askAuth, guest]);
  const [keys, setKeys] = useState(false);
  const [nested, setNested] = useState(false);
  const [calendarWide, setCalendarWide] = useState(false);
  const armed = useRef(0);
  const tabsRef = useRef<HTMLDivElement>(null);
  const mobileNavRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = mobileNavRef.current;
    if (!nav) return;
    const root = document.documentElement;
    const update = () => {
      const height = nav.getBoundingClientRect().height;
      if (height > 0) root.style.setProperty("--player-bottom", `calc(${Math.ceil(height)}px + .5rem)`);
      else root.style.removeProperty("--player-bottom");
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(nav);
    window.addEventListener("resize", update);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", update);
      root.style.removeProperty("--player-bottom");
    };
  }, [nested]);

  useEffect(() => {
    const sync = () => {
      const want = document.documentElement.dataset.tour === "more";
      const narrow = window.matchMedia("(max-width: 767px)").matches;
      setMore(want && narrow);
    };
    sync();
    window.addEventListener("vv-circle-more", sync);
    return () => window.removeEventListener("vv-circle-more", sync);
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
      if (event.isComposing) return;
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
        (document.getElementById("circle-people") || document.getElementById("shelf-search"))?.focus();
        return;
      }
      if (event.key === "n" && tab === "feed") {
        event.preventDefault();
        document.getElementById("feed-composer")?.focus();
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
  }, [tab]);

  useEffect(() => {
    function go() {
      const jump = readJump();
      if (!jump) return;
      if (jump.book) pick("play");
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
  const title = ui(lang, titleKey);
  const order: CircleTab[] = ["chat", "feed", "play", "services", "disk", "bank", "shop", "apps"];
  const column =
    tab === "feed" ? "max-w-[42rem]" : tab === "bank" || tab === "apps" ? "max-w-6xl" : tab === "disk" || tab === "shop" ? "max-w-[45rem]" : tab === "services" ? (calendarWide ? "max-w-[80rem]" : "max-w-[60rem]") : tab === "play" ? "max-w-[60rem]" : "max-w-none";
  const inService = tab === "services" && (nested || Boolean(serviceView(svc)));
  const mainTabs: CircleTab[] = ["chat", "feed", "play", "services"];
  const moreTabs: CircleTab[] = admin ? ["disk", "bank", "shop", "apps", "admin"] : ["disk", "bank", "shop", "apps"];

  function scrollTop() {
    document.querySelector("[data-circle-pane] .overflow-y-auto")?.scrollTo({ top: 0 });
  }

  // Apps are available to guests. Replace their view temporarily when another tab
  // needs an account so the existing Circle dialog remains the only modal layer.
  if (guest && askAuth) {
    return <CircleGate backToApps onClose={() => setAskAuth(false)} onComplete={() => setAskAuth(false)} />;
  }

  return (
    <div className="flex h-full min-h-0 bg-elev">
      <nav className="hidden w-60 shrink-0 flex-col border-r border-line xl:flex" aria-label={ui(lang, "circle")} data-site-nav="sections">
        <div className="p-3">
          {onClose ? <ToChat onClick={onClose} wide /> : null}
        </div>
        <div role="tablist" aria-orientation="vertical" className="flex min-h-0 flex-1 flex-col gap-1 px-2">
          {order.map((id) => (
            <RailTab key={id} id={id} active={tab === id} label={ui(lang, id === "chat" ? "messages" : id)} onClick={() => pick(id, true)} />
          ))}
          {admin ? <RailTab id="admin" active={tab === "admin"} label={ui(lang, "admin")} onClick={() => pick("admin", true)} /> : null}
        </div>
        <div className="p-3">
          <UserButton compact onTheme={onTheme ? () => onTheme(theme === "dark" ? "light" : "dark") : undefined} theme={theme} />
        </div>
      </nav>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex min-h-14 items-center gap-2 border-b border-line px-2 pt-[env(safe-area-inset-top)]">
          {onClose ? (
            <button type="button" className="press inline-flex size-11 items-center justify-center rounded-2xl text-fg xl:hidden" aria-label={inService ? ui(lang, "services") : ui(lang, "toChat")} data-site-nav="home" onClick={() => {
              if (inService) {
                window.dispatchEvent(new Event("vv-service-back"));
                return;
              }
              onClose();
            }}>
              <ChevronLeft className="size-5" strokeWidth={2.25} aria-hidden="true" />
            </button>
          ) : null}
          <h1 className="min-w-0 flex-1 truncate font-serif text-xl leading-tight">{title}</h1>
          {onSearch ? <button type="button" aria-label={searchLabel(lang)} title={searchLabel(lang)}
            aria-haspopup="dialog" onClick={onSearch}
            className="press grid size-11 shrink-0 place-items-center rounded-xl text-muted hover:bg-subtle">
            <Search className="size-4" aria-hidden="true" />
          </button> : null}
          {admin ? (
            <button type="button" className="desktop-only-nav press h-9 items-center rounded-xl border border-line px-2.5 text-xs" onClick={() => pick("admin", true)}>
              {ui(lang, "admin")}
            </button>
          ) : null}
          {onClose ? <button type="button" className="press min-h-10 rounded-xl border border-line px-3 text-xs xl:hidden" data-site-nav="home" onClick={onClose}>ИИ-чат</button> : null}
          {onTheme ? (
            <button
              type="button"
              className="press hidden size-11 items-center justify-center rounded-2xl border border-line text-muted md:inline-flex xl:hidden"
              aria-label={theme === "dark" ? "Светлая тема" : "Тёмная тема"}
              onClick={() => onTheme(theme === "dark" ? "light" : "dark")}
            >
              {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </button>
          ) : null}
          <span className="xl:hidden">
            <UserButton compact onTheme={onTheme ? () => onTheme(theme === "dark" ? "light" : "dark") : undefined} theme={theme} />
          </span>
        </header>
        <div ref={tabsRef} role="tablist" aria-label={ui(lang, "circle")} data-site-nav="sections" className="snap-row hidden gap-1 px-3 py-2 md:flex xl:hidden" onKeyDown={(event) => onTabKey(event, order, tab, (id) => pick(id, true))}>
          {order.map((id) => (
            <TabButton key={id} tour={`place-${id}`} active={tab === id} onClick={() => { if (tab === id) scrollTop(); else pick(id, true); }}>
              <TabIcon id={id} />
              {ui(lang, id === "chat" ? "messages" : id)}
            </TabButton>
          ))}
          {admin ? (
            <TabButton active={tab === "admin"} onClick={() => pick("admin", true)}>
              <Shield className="size-3.5" aria-hidden="true" />
              {ui(lang, "admin")}
            </TabButton>
          ) : null}
        </div>
        <SectionSwipe tabs={order} active={order.includes(tab) ? tab : "chat"} paused={inService} onChange={(id) => pick(id, true)}>
          <div ref={paneRef} data-circle-pane className={cn("mx-auto flex h-full min-h-0 w-full flex-col pb-[var(--player-dock,0px)]", column)}>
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
              <Messenger openRoom={tab === "chat" ? roomId : null} />
            )}
            </SectionBoundary>
          </div>
        </SectionSwipe>
        <nav ref={mobileNavRef} data-site-nav="sections" className={cn("circle-nav relative grid shrink-0 grid-cols-5 border-t border-line bg-elev pt-1.5 pb-[max(0.9rem,env(safe-area-inset-bottom))] md:hidden", inService && "hidden")} aria-label={ui(lang, "circle")}>
          <span
            className="circle-drop"
            style={{ "--tab-index": mainTabs.indexOf(tab) >= 0 ? mainTabs.indexOf(tab) : 4 } as import("react").CSSProperties}
            aria-hidden="true"
          />
          {mainTabs.map((id) => (
            <button
              key={id}
              type="button"
              className={cn("circle-nav-item press flex min-h-16 flex-col items-center justify-center gap-1 px-0.5 text-[11px] leading-none min-[400px]:text-xs", tab === id ? "text-fg" : "text-muted")}
              data-tour={`place-${id}`}
              aria-current={tab === id ? "page" : undefined}
              onClick={() => {
                if (tab === id) scrollTop();
                else pick(id, true);
              }}
            >
              <TabIcon id={id} big />
              <span className="max-w-full truncate">{ui(lang, id === "chat" ? "messages" : id)}</span>
            </button>
          ))}
          <button
            type="button"
            className={cn("circle-nav-item press flex min-h-16 flex-col items-center justify-center gap-1 px-0.5 text-[11px] leading-none min-[400px]:text-xs", moreTabs.includes(tab) ? "text-fg" : "text-muted")}
            aria-current={moreTabs.includes(tab) ? "page" : undefined}
            aria-expanded={more}
            onClick={() => {
              if (moreTabs.includes(tab)) scrollTop();
              setMore(true);
            }}
          >
            <MoreHorizontal className="size-6" />
            <span>Ещё</span>
          </button>
        </nav>
      </div>
      {more ? <MoreSheet title="Ещё" onClose={() => setMore(false)}>
        {moreTabs.map((id) => (
          <button key={id} type="button" data-tour={`place-${id}`} className="press flex min-h-12 w-full items-center gap-2 rounded-2xl px-3 text-left text-base" onClick={() => { setMore(false); pick(id, true); }}>
            <TabIcon id={id} />
            {ui(lang, id === "admin" ? "admin" : id)}
          </button>
        ))}
      </MoreSheet> : null}
      {keys ? <MoreSheet title="Клавиши" onClose={() => setKeys(false)}>
        <p className="px-3 py-2 text-sm text-muted">Esc — закрыть. [ ] — раздел. g, затем m f p s d b h a — перейти. / — поиск. n — новая запись. j k — записи.</p>
      </MoreSheet> : null}
    </div>
  );
}

const ICONS = {
  chat: MessageCircle,
  feed: Newspaper,
  play: BookOpen,
  services: Compass,
  disk: HardDrive,
  bank: Landmark,
  shop: ShoppingBag,
  apps: MonitorSmartphone,
  admin: Shield,
} as const;

function TabIcon({ id, big = false }: { id: CircleTab; big?: boolean }) {
  const Icon = ICONS[id];
  return <Icon className={big ? "size-6" : "size-4"} aria-hidden="true" />;
}

function RailTab({ id, active, label, onClick }: { id: CircleTab; active: boolean; label: string; onClick: () => void }) {
  return (
    <button type="button" role="tab" aria-selected={active} data-tour={`place-${id}`} className={cn("circle-tab press flex h-10 items-center gap-2 rounded-xl px-3 text-left text-sm", active ? "bg-subtle text-fg" : "text-muted")} onClick={onClick}>
      <TabIcon id={id} />
      <span className="truncate">{label}</span>
    </button>
  );
}

function ToChat({ onClick, wide = false }: { onClick: () => void; wide?: boolean }) {
  const lang = useLang();
  return (
    <button type="button" className={cn("press inline-flex h-11 items-center gap-1.5 rounded-2xl bg-accent px-3 text-sm font-medium text-accent-fg", wide && "w-full")} aria-label={ui(lang, "toChat")} data-site-nav="home" onClick={onClick}>
      <ChevronLeft className="size-4 shrink-0" strokeWidth={2.25} aria-hidden="true" />
      <span className="leading-none">{ui(lang, "toChat")}</span>
    </button>
  );
}

function TabButton({ active, onClick, tour, children }: { active: boolean; onClick: () => void; tour?: string; children: ReactNode }) {
  return (
    <button type="button" role="tab" aria-selected={active} data-tour={tour} onClick={onClick} className={cn("circle-tab press inline-flex h-10 shrink-0 snap-start items-center gap-2 rounded-xl px-3 text-sm whitespace-nowrap", active ? "bg-subtle text-fg" : "text-muted")}>
      {children}
    </button>
  );
}

function onTabKey(event: { key: string; preventDefault: () => void }, order: CircleTab[], tab: CircleTab, pick: (id: CircleTab) => void) {
  if (event.key !== "ArrowRight" && event.key !== "ArrowLeft" && event.key !== "Home" && event.key !== "End") return;
  event.preventDefault();
  const at = Math.max(0, order.indexOf(tab));
  const next = event.key === "Home" ? order[0] : event.key === "End" ? order[order.length - 1] : order[at + (event.key === "ArrowRight" ? 1 : -1)];
  if (next) pick(next);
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

function MoreSheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const [node, setNode] = useState<HTMLElement | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => setNode(document.body), []);
  useEffect(() => pushBackLayer(() => closeRef.current()), []);
  if (!node) return null;
  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-end bg-black/50" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} className="w-full rounded-t-3xl border border-line bg-elev px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]" onClick={(event) => event.stopPropagation()}>
        <p className="px-2 pb-2 text-center text-xs text-faint">{title}</p>
        {children}
      </div>
    </div>,
    node,
  );
}
