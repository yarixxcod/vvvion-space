import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { Spinner } from "./spinner";
import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from "lucide-react";
import { toast, useSonner } from "sonner";
import { useTx } from "@/lib/lang";
import { isNetworkError, NETWORK_NOTICE } from "@/lib/load-error";

const MAX_VISIBLE = 3;
const MOBILE_NOTICES = "(max-width: 640px), (pointer: coarse) and (max-height: 500px)";
/** Two notices are the most a phone can show without hiding the conversation. */
const MAX_PHONE = 2;
const SWIPE_AWAY = 56;

/** Long enough to read; errors and offers to act stay a little longer. */
export function noticeDuration(item: Pick<Notice, "duration" | "type" | "action" | "title" | "description">) {
  if (item.duration !== undefined) return item.duration;
  const base = item.type === "error" || item.action ? 6000 : item.type === "warning" ? 5000 : 3000;
  const letters = [item.title, item.description].reduce<number>((sum, part) => sum + (typeof part === "string" ? part.length : 0), 0);
  return Math.min(9000, Math.max(base, 1500 + letters * 55));
}
const NETWORK_TOAST_ID = "vvvion:network";

type Notice = ReturnType<typeof useSonner>["toasts"][number];
type ToastAction = { label: ReactNode; onClick: (event: MouseEvent<HTMLButtonElement>) => void };
function isAction(value: Notice["action"]): value is ToastAction {
  return typeof value === "object" && value !== null && "label" in value && "onClick" in value;
}

function Popup({ item, closeLabel }: { item: Notice; closeLabel: string }) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(() => document.hidden);
  const duration = noticeDuration(item);
  const remaining = useRef(duration);
  const row = useRef<HTMLLIElement>(null);
  const swipe = useRef<{ id: number; x: number; y: number; moved: boolean } | null>(null);
  const [held, setHeld] = useState(false);
  const paused = hovered || focused || hidden || held;

  useEffect(() => {
    const onVisibility = () => setHidden(document.hidden);
    document.addEventListener("visibilitychange", onVisibility);
    onVisibility();
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);
  useEffect(() => {
    remaining.current = duration;
  }, [duration, item.title, item.description, item.type]);
  useEffect(() => {
    if (paused || duration === Infinity || item.type === "loading") return;
    const start = performance.now();
    const timer = window.setTimeout(() => {
      toast.dismiss(item.id);
      item.onAutoClose?.(item);
    }, remaining.current);
    return () => {
      window.clearTimeout(timer);
      remaining.current = Math.max(0, remaining.current - (performance.now() - start));
    };
  }, [item, duration, paused]);

  const Icon =
    item.type === "success"
      ? CircleCheck
      : item.type === "error"
        ? CircleAlert
        : item.type === "warning"
          ? TriangleAlert
          : item.type === "loading"
            ? Spinner
            : Info;
  const close = () => {
    toast.dismiss(item.id);
    item.onDismiss?.(item);
  };
  const canClose = item.dismissible !== false;
  const slide = (offset: number) => {
    if (!row.current) return;
    row.current.style.transform = offset ? `translateX(${offset}px)` : "";
    row.current.style.opacity = offset ? String(Math.max(0.25, 1 - Math.abs(offset) / 220)) : "";
  };
  const release = (offset: number) => {
    const moved = swipe.current?.moved;
    swipe.current = null;
    setHeld(false);
    if (moved && Math.abs(offset) > SWIPE_AWAY) close();
    else slide(0);
  };
  const button = (action: Notice["action"], kind: "action" | "cancel") =>
    isAction(action) ? (
      <button
        className="vv-notice-button"
        data-variant={kind}
        type="button"
        onClick={(event) => {
          action.onClick(event);
          if (!event.defaultPrevented) close();
        }}
      >
        {action.label}
      </button>
    ) : (
      action
    );

  return (
    <li
      ref={row}
      className="vv-notice"
      onPointerDown={(event) => {
        if (!canClose || event.pointerType === "mouse" || !event.isPrimary) return;
        swipe.current = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
        setHeld(true);
      }}
      onPointerMove={(event) => {
        const start = swipe.current;
        if (!start || start.id !== event.pointerId) return;
        const offset = event.clientX - start.x;
        if (!start.moved) {
          if (Math.abs(offset) < 10 || Math.abs(offset) < Math.abs(event.clientY - start.y)) return;
          start.moved = true;
          event.currentTarget.setPointerCapture(event.pointerId);
        }
        slide(offset);
      }}
      onPointerUp={(event) => { if (swipe.current?.id === event.pointerId) release(event.clientX - swipe.current.x); }}
      onPointerCancel={() => release(0)}
      data-kind={item.type || "info"}
      data-testid={item.testId}
      onPointerEnter={(event) => { if (event.pointerType === "mouse") setHovered(true); }}
      onPointerLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
      }}
    >
      <span className="vv-notice-icon" aria-hidden="true">
        {item.icon ?? <Icon size={18} />}
      </span>
      <div
        className="vv-notice-content"
        data-inline-action={
          Boolean(isAction(item.action) && !item.cancel && !item.description) || undefined
        }
      >
        <div className="vv-notice-title">
          {typeof item.title === "function" ? item.title() : item.title}
        </div>
        {item.description ? (
          <div className="vv-notice-description">
            {typeof item.description === "function" ? item.description() : item.description}
          </div>
        ) : null}
        {item.action || item.cancel ? (
          <div className="vv-notice-actions">
            {button(item.cancel, "cancel")}
            {button(item.action, "action")}
          </div>
        ) : null}
      </div>
      {item.dismissible !== false && item.closeButton !== false ? (
        <button className="vv-notice-close" type="button" aria-label={closeLabel} onClick={close}>
          <X size={17} aria-hidden="true" />
        </button>
      ) : null}
    </li>
  );
}

/** Sonner supplies events, but only mounted entries have timers/count toward the visible stack. */
export function ToastStack() {
  const tx = useTx();
  const { toasts } = useSonner();
  const handled = useRef(new Set<Notice["id"]>());
  const rail = useRef<HTMLElement>(null);
  const [compact, setCompact] = useState(false);
  const [phone, setPhone] = useState(false);
  const hasNotices = toasts.length > 0;
  useEffect(() => {
    if (!hasNotices) return;
    const viewport = window.visualViewport;
    const mobile = window.matchMedia(MOBILE_NOTICES);
    let frame = 0;
    const sync = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        setPhone(mobile.matches);
        if (!mobile.matches) {
          setCompact(false);
          return;
        }
        const atNormalScale = viewport && viewport.scale === 1;
        const top = atNormalScale ? viewport.offsetTop : 0;
        const bottom = top + (atNormalScale ? viewport.height : window.innerHeight);
        const headerBottom = document.querySelector("[data-chat-header]")?.getBoundingClientRect().bottom;
        const composerTop = document.querySelector(".composer-dock")?.getBoundingClientRect().top;
        const start = Math.max(top, headerBottom ?? top);
        // Cap the rail above the composer even with long drafts or a short keyboard viewport.
        const end = composerTop === undefined ? bottom : Math.min(bottom, composerTop);
        const room = Math.max(0, end - start);
        rail.current?.style.setProperty("--vv-notice-anchor", Math.ceil(start) + "px");
        rail.current?.style.setProperty("--vv-notice-room", Math.floor(room) + "px");
        setCompact(room < 360);
      });
    };
    const observer = new ResizeObserver(sync);
    for (const element of document.querySelectorAll(".app-root, [data-chat-header], .composer-dock")) {
      observer.observe(element);
    }
    window.addEventListener("resize", sync);
    viewport?.addEventListener("resize", sync);
    viewport?.addEventListener("scroll", sync);
    sync();
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", sync);
      viewport?.removeEventListener("resize", sync);
      viewport?.removeEventListener("scroll", sync);
      window.cancelAnimationFrame(frame);
    };
  }, [hasNotices]);
  const rawNetworkNotices = toasts.filter(
    (item) =>
      item.id !== NETWORK_TOAST_ID &&
      (isNetworkError(item.title) || isNetworkError(item.description)),
  );
  const networkLabel = tx({
    ru: "Не удалось связаться с сервером.",
    en: "Could not reach the server.",
    kk: "Сервермен байланысу мүмкін болмады.",
  });

  useEffect(() => {
    const announce = () => toast.warning(networkLabel, { id: NETWORK_TOAST_ID, duration: 6500 });
    window.addEventListener(NETWORK_NOTICE, announce);
    return () => window.removeEventListener(NETWORK_NOTICE, announce);
  }, [networkLabel]);

  useEffect(() => {
    const raw = toasts.filter(
      (item) =>
        item.id !== NETWORK_TOAST_ID &&
        (isNetworkError(item.title) || isNetworkError(item.description)),
    );
    const newRaw = raw.filter((item) => !handled.current.has(item.id));
    handled.current = new Set(raw.map((item) => item.id));
    if (!newRaw.length) return;
    for (const item of newRaw) toast.dismiss(item.id);
    toast.warning(networkLabel, { id: NETWORK_TOAST_ID, duration: 6500 });
  }, [networkLabel, toasts]);

  const hiddenIds = new Set(rawNetworkNotices.map((item) => item.id));
  const visible = toasts
    .filter((item) => !hiddenIds.has(item.id))
    .slice(compact ? -1 : phone ? -MAX_PHONE : -MAX_VISIBLE)
    .reverse();
  const label = tx({ ru: "Уведомления", en: "Notifications", kk: "Хабарландырулар" });
  const closeLabel = tx({
    ru: "Закрыть уведомление",
    en: "Dismiss notification",
    kk: "Хабарландыруды жабу",
  });
  return (
    <section
      ref={rail}
      className="vv-notice-rail"
      aria-label={label}
      aria-live="polite"
      aria-relevant="additions text"
    >
      <ol className="vv-notice-list">
        {visible.map((item) => (
          <Popup key={item.id} item={item} closeLabel={closeLabel} />
        ))}
      </ol>
    </section>
  );
}
