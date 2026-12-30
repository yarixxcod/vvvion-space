import { searchLabel } from "./global-search";
import { PageLoader } from "./page-loader";
import { SectionBoundary } from "@/components/yaronetic/section-unavailable";
import { useSectionScroll } from "@/lib/section-scroll";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, Search, Share2 } from "lucide-react";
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
import { AppsDesk, shareApps } from "@/components/yaronetic/apps-desk";
import { Wordmark } from "@/components/yaronetic/wordmark";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { getAccess, type Access } from "@/lib/social/admin";
import { menuOf, upOf, type CircleTab, type MenuPlace } from "@/lib/places";
import { MainBar } from "./main-menu";
import { ProfilePlace } from "./profile-place";
import { serviceView } from "@/lib/service-view";
import { readJump } from "@/lib/jump";
import { ui } from "@/lib/i18n";
import { useLang, useTx } from "@/lib/lang";
import { cn } from "@/lib/utils";
import { haptic } from "@/lib/haptic";
import { useNativeAct, useNativeBars, type NativeAct } from "@/lib/native-bars";
import "./bars.css";
import { useGestureSurface, pushBackLayer } from "@/lib/app-back";
import { useSwipe } from "@/lib/gestures/use-swipe";

/** The sections of this window in the order of the menu. */
const ORDER: CircleTab[] = ["chat", "feed", "services", "profile"];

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
          {tx({ ru: "Войдите или создайте аккаунт, чтобы открыть этот раздел.", en: "Sign in or create an account to open this section.", kk: "Бұл бөлімді ашу үшін кіріңіз немесе аккаунт тіркеңіз." })}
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
  unread = 0,
  roomId = null,
  svc = null,
  eventId = null,
}: {
  onClose?: () => void;
  onSearch?: () => void;
  tab?: CircleTab;
  onTab?: (tab: CircleTab) => void;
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

  return <Home onClose={onClose} onSearch={onSearch} initialTab={initialTab} onTab={onTab} unread={unread} roomId={roomId} svc={svc} eventId={eventId} />;
}

function Home({
  onClose,
  onSearch,
  initialTab,
  onTab,
  unread,
  roomId,
  svc,
  eventId,
}: {
  onClose?: () => void;
  onSearch?: () => void;
  initialTab: CircleTab;
  onTab?: (tab: CircleTab) => void;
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
    const jump: Record<string, CircleTab> = { m: "chat", f: "feed", p: "play", s: "services", d: "disk", b: "bank", h: "shop", a: "apps", u: "profile" };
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
        const next = ORDER[ORDER.indexOf(menuOf(tab)) + (event.key === "]" ? 1 : -1)];
        if (next) pick(next, true);
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.altKey && (event.key === "ArrowLeft" || event.key === "ArrowRight") && !typing) {
        event.preventDefault();
        const next = ORDER[ORDER.indexOf(menuOf(tab)) + (event.key === "ArrowRight" ? 1 : -1)];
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
  const up = upOf(tab);
  // One step back from a section inside another one, as in the app: the wallet closes to the profile, the storage to the services.
  const stepUp = useRef(() => {});
  stepUp.current = () => { if (up) pick(up, true); };
  useEffect(() => up && !(guest && tab === "apps") ? pushBackLayer(() => stepUp.current()) : undefined, [up, guest, tab]);
  const title = tab === "chat" ? tx({ ru: "Чаты", en: "Chats", kk: "Чаттар" }) : tab === "profile" ? tx({ ru: "Профиль", en: "Profile", kk: "Профиль" }) : tab === "play" ? tx({ ru: "Досуг", en: "Leisure", kk: "Демалыс" }) : ui(lang, tab);
  const column =
    tab === "feed" ? "max-w-3xl" : tab === "bank" || tab === "apps" || tab === "profile" ? "max-w-6xl" : tab === "shop" ? "max-w-[64rem]" : tab === "disk" ? "max-w-[64rem]" : tab === "services" ? (calendarWide ? "max-w-[80rem]" : "max-w-[72rem]") : tab === "play" ? "max-w-[60rem]" : "max-w-none";
  const inService = tab === "services" && (nested || Boolean(serviceView(svc)));

  useNativeBars({ tabs: inService || inThread ? "" : "circle", tab, title, head: !inThread, back: inService ? "service" : onClose ? "home" : "", unread, admin, over: true });
  useNativeAct(useCallback((name: NativeAct, value: string) => {
    if (name === "tab") { if (value === tab) scrollTop(); else pick(value as CircleTab, true); }
    else if (name === "back") { if (inService) window.dispatchEvent(new Event("vv-service-back")); else if (up) stepUp.current(); else onClose?.(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- "pick" only reads the values listed here
  }, [inService, onClose, tab, up]));

  function onMenu(id: MenuPlace) {
    if (id === "ai") onClose?.();
    else if (id === tab) scrollTop();
    else pick(id, true);
  }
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
      <div className="circle-column relative flex min-w-0 flex-1 flex-col" data-nav={inService || inThread ? undefined : ""}>
        <header data-site-bar data-place={tab} data-off={inThread ? "" : undefined} className="isles shrink-0">
          {inService || up ? (
            <button type="button" className={cn("press isle", inService && "isle--narrow")} data-site-nav="home" aria-label={inService || up === "services" ? tx({ ru: "Назад в Сервисы", en: "Back to Services", kk: "Қызметтерге оралу" }) : tx({ ru: "Назад в Профиль", en: "Back to Profile", kk: "Профильге оралу" })} onClick={() => {
              if (inService) window.dispatchEvent(new Event("vv-service-back"));
              else stepUp.current();
            }}>
              <ChevronLeft strokeWidth={2.25} aria-hidden="true" />
            </button>
          ) : null}
          <h1 className="isle isle--title font-serif"><span>{title}</span></h1>
          <span className="isles-gap" />
          {tab === "apps" ? <button type="button" aria-label={ui(lang, "share")} title={ui(lang, "share")} onClick={() => void shareApps(lang)} className="press isle"><Share2 aria-hidden="true" /></button> : null}
          {onSearch ? <button type="button" aria-label={searchLabel(lang)} title={searchLabel(lang)}
            aria-haspopup="dialog" onClick={onSearch}
            className="press isle isle--narrow">
            <Search aria-hidden="true" />
          </button> : null}
        </header>
        <SectionSwipe tabs={ORDER} active={menuOf(tab)} paused={inService || inThread || Boolean(up)} onChange={(id) => pick(id, true)}>
          <div ref={paneRef} id="circle-panel" role="region" aria-label={title} data-circle-pane className={cn("mx-auto flex h-full min-h-0 w-full flex-col pb-[var(--player-dock,0px)]", column)}>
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
              <Services onPlace={(id) => pick(id, true)} initial={serviceView(svc) ?? null} eventId={eventId || undefined} onWide={setCalendarWide} onNested={setNested} />
            ) : tab === "disk" ? (
              <Disk />
            ) : tab === "bank" ? (
              <Bank />
            ) : tab === "shop" ? (
              <Shop />
            ) : tab === "apps" ? (
              <AppsDesk />
            ) : tab === "profile" ? (
              <ProfilePlace admin={admin} onPlace={(id) => pick(id, true)} />
            ) : (
              <Messenger openRoom={tab === "chat" ? roomId : null} onThreadOpen={setThreadOpen} />
            )}
            </SectionBoundary>
          </div>
        </SectionSwipe>
        <MainBar ref={mobileNavRef} className="circle-nav" active={menuOf(tab)} unread={unread} off={inService || inThread} onPick={onMenu} />
      </div>
      {keys ? <KeysSheet title={tx({ ru: "Клавиши", en: "Keyboard shortcuts", kk: "Перне тіркесімдері" })} onClose={() => setKeys(false)}>
        <p className="px-3 py-2 text-sm text-muted">{tx({ ru: "Esc: закрыть окно. [ ]: раздел. g, затем m f p s d b h a u: перейти. /: поиск. n: новая запись. j k: записи.", en: "Esc: close the dialog. [ ]: switch tabs. g then m f p s d b h a u: go to a tab. /: search. n: new post. j k: browse posts.", kk: "Esc: терезені жабу. [ ]: бөлім ауыстыру. g, содан кейін m f p s d b h a u: бөлімге өту. /: іздеу. n: жаңа жазба. j k: жазбаларды қарау." })}</p>
      </KeysSheet> : null}
    </div>
  );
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

function KeysSheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const [node, setNode] = useState<HTMLElement | null>(null);
  const closeRef = useRef(onClose);
  const dialogRef = useRef<HTMLDivElement>(null);
  closeRef.current = onClose;
  useEffect(() => setNode(document.body), []);
  useEffect(() => {
    if (!node) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialogRef.current?.focus();
    return () => previous?.focus();
  }, [node]);
  useEffect(() => pushBackLayer(() => closeRef.current()), []);
  if (!node) return null;
  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-end vv-sheet-scrim sm:items-center sm:justify-center sm:p-4" onClick={onClose}>
      <div ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); onClose(); } }} className="vv-sheet w-full px-3 pt-3 sm:max-w-md" onClick={(event) => event.stopPropagation()}>
        <p className="px-2 pb-2 text-center text-xs text-faint">{title}</p>
        {children}
      </div>
    </div>,
    node,
  );
}
