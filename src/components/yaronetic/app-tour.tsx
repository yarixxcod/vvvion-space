import { useEffect, useId, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Compass, X } from "lucide-react";
import { createPortal } from "react-dom";
import { fill, ui, type UiKey } from "@/lib/i18n";
import { useLang } from "@/lib/lang";
import { pushBackLayer } from "@/lib/app-back";
import type { CircleTab } from "@/lib/places";

type Step = {
  target: string;
  smallTarget?: string;
  place: CircleTab | null;
  more: boolean;
  title: UiKey;
  body: UiKey;
};

const STEPS: Step[] = [
  { target: "composer", place: null, more: false, title: "tourWriteTitle", body: "tourWriteBody" },
  { target: "answer-settings", smallTarget: "composer-add", place: null, more: false, title: "tourSettingsTitle", body: "tourSettingsBody" },
  { target: "history", place: null, more: false, title: "tourHistoryTitle", body: "tourHistoryBody" },
  { target: "circle", place: null, more: false, title: "tourCircleTitle", body: "tourCircleBody" },
  { target: "place-chat", place: "chat", more: false, title: "tourMessagesTitle", body: "tourMessagesBody" },
  { target: "place-feed", place: "feed", more: false, title: "tourFeedTitle", body: "tourFeedBody" },
  { target: "place-play", place: "play", more: false, title: "tourPlayTitle", body: "tourPlayBody" },
  { target: "place-services", place: "services", more: false, title: "tourServicesTitle", body: "tourServicesBody" },
  { target: "place-more", place: "services", more: false, title: "tourMoreTitle", body: "tourMoreBody" },
  { target: "place-disk", place: "disk", more: true, title: "tourDiskTitle", body: "tourDiskBody" },
  { target: "place-bank", place: "bank", more: true, title: "tourBankTitle", body: "tourBankBody" },
  { target: "place-shop", place: "shop", more: true, title: "tourShopTitle", body: "tourShopBody" },
  { target: "place-apps", place: "apps", more: true, title: "tourAppsTitle", body: "tourAppsBody" },
];

const WRITE_NARROW = {
  ru: "Напишите вопрос. Нажмите «+», чтобы включить поиск или генерацию картинки либо прикрепить файл.",
  en: "Write your question. Open + for web search, image generation, or a file attachment.",
  kk: "Сұрағыңызды жазыңыз. Іздеуді не сурет жасауды қосу немесе файл тіркеу үшін «+» түймесін басыңыз.",
};
const WRITE_WIDE = {
  ru: "Напишите вопрос. Поиск, генерация картинки и прикрепление файлов находятся под полем.",
  en: "Write your question. Web search, image generation, and attachments are below the field.",
  kk: "Сұрағыңызды жазыңыз. Өрістің астында іздеу, сурет жасау және файл тіркеу батырмалары бар.",
};
const HISTORY_BODY = {
  ru: "Откройте историю, чтобы вернуться к прошлому диалогу или начать новый чат.",
  en: "Open history to return to an earlier conversation or start a new chat.",
  kk: "Алдыңғы диалогқа оралу немесе жаңа чат бастау үшін тарихты ашыңыз.",
};
const NARROW_COMPOSER = "(width < 64rem)";

type Rect = { top: number; left: number; width: number; height: number };

function visibleTarget(name: string) {
  return [...document.querySelectorAll<HTMLElement>(`[data-tour="${name}"]`)].find((node) => {
    const style = getComputedStyle(node);
    const box = node.getBoundingClientRect();
    return style.visibility !== "hidden" && box.width >= 8 && box.height >= 8 &&
      !node.closest("[inert], [hidden]");
  });
}

const readViewport = () => {
  const view = window.visualViewport;
  const top = view?.offsetTop ?? 0;
  const left = view?.offsetLeft ?? 0;
  return { top, left, width: view?.width ?? window.innerWidth, height: view?.height ?? window.innerHeight };
};

function clippedSpot(node: HTMLElement) {
  const box = node.getBoundingClientRect();
  const view = readViewport();
  const top = Math.max(view.top, box.top);
  const left = Math.max(view.left, box.left);
  const right = Math.min(view.left + view.width, box.right);
  const bottom = Math.min(view.top + view.height, box.bottom);
  return right - left >= 8 && bottom - top >= 8
    ? { top, left, width: right - left, height: bottom - top }
    : null;
}

function sameRect(a: Rect | null, b: Rect | null) {
  return a === b || Boolean(a && b && a.top === b.top && a.left === b.left && a.width === b.width && a.height === b.height);
}

export function AppTour({
  index,
  open,
  onIndex,
  onClose,
  onPlace,
}: {
  index: number;
  open: boolean;
  onIndex: (next: number) => void;
  onClose: () => void;
  onPlace: (tab: CircleTab | null) => void;
}) {
  const lang = useLang();
  const titleId = useId();
  const bodyId = useId();
  const cardRef = useRef<HTMLDivElement>(null);
  const dismissRef = useRef<HTMLButtonElement>(null);
  const [cardHeight, setCardHeight] = useState(200);
  const [view, setView] = useState<Rect | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const placeRef = useRef(onPlace);
  placeRef.current = onPlace;
  const [node, setNode] = useState<HTMLElement | null>(null);
  const [rect, setRect] = useState<Rect | null>(null);
  const step = STEPS[index];
  const ready = Boolean(view);

  useEffect(() => setNode(document.body), []);

  useEffect(() => {
    if (!node || !cardRef.current) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const observer = new ResizeObserver(([entry]) => {
      const height = (entry?.target as HTMLElement | undefined)?.scrollHeight;
      if (height) setCardHeight(height);
    });
    observer.observe(cardRef.current);
    dismissRef.current?.focus({ preventScroll: true });
    return () => {
      observer.disconnect();
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, [node, ready]);

  useEffect(() => {
    const current = STEPS[index];
    if (!current) return;
    document.documentElement.dataset.tour = current.more ? "more" : "on";
    placeRef.current(current.place);
    window.dispatchEvent(new CustomEvent("vv-circle-more", { detail: current.more }));
    return () => {
      delete document.documentElement.dataset.tour;
    };
  }, [index]);

  useEffect(() => {
    const current = STEPS[index];
    if (!current) return;
    let frame = 0;
    let lastTarget: HTMLElement | undefined;
    const measure = () => {
      frame = 0;
      const viewport = readViewport();
      setView(old => sameRect(old, viewport) ? old : viewport);
      const targetName = window.matchMedia(NARROW_COMPOSER).matches
        ? current.smallTarget ?? (index === 0 ? "composer-add" : current.target)
        : current.target;
      const target = visibleTarget(targetName) ?? visibleTarget(current.target) ??
        (current.target === "place-more" ? visibleTarget("sections-nav") : undefined);
      if (target && target !== lastTarget && !clippedSpot(target)) {
        target.scrollIntoView({ behavior: "instant", block: "nearest", inline: "nearest" });
      }
      lastTarget = target;
      const spot = target ? clippedSpot(target) : null;
      setRect(old => sameRect(old, spot) ? old : spot);
    };
    const requestMeasure = () => { if (!frame) frame = requestAnimationFrame(measure); };
    const timers = [0, 80, 180, 300, 520, 900, 1600].map((ms) => window.setTimeout(requestMeasure, ms));
    const resize = new ResizeObserver(requestMeasure);
    if (cardRef.current) resize.observe(cardRef.current);
    window.addEventListener("resize", requestMeasure);
    window.addEventListener("scroll", requestMeasure, true);
    window.visualViewport?.addEventListener("resize", requestMeasure);
    window.visualViewport?.addEventListener("scroll", requestMeasure);
    return () => {
      cancelAnimationFrame(frame);
      timers.forEach((id) => window.clearTimeout(id));
      resize.disconnect();
      window.removeEventListener("resize", requestMeasure);
      window.removeEventListener("scroll", requestMeasure, true);
      window.visualViewport?.removeEventListener("resize", requestMeasure);
      window.visualViewport?.removeEventListener("scroll", requestMeasure);
    };
  }, [index, open, node]);

  // Re-register after underlying Circle/More layers mount so Android back
  // dismisses the guide, not the screen that it is highlighting.
  useEffect(() => {
    let off = pushBackLayer(() => closeRef.current());
    const timer = window.setTimeout(() => {
      off();
      off = pushBackLayer(() => closeRef.current());
    }, 0);
    return () => { window.clearTimeout(timer); off(); };
  }, [index, open, node]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Tab") {
        const controls = cardRef.current?.querySelectorAll<HTMLButtonElement>("button:not([disabled])");
        if (!controls?.length) return;
        const first = controls[0];
        const last = controls[controls.length - 1];
        if (!cardRef.current?.contains(document.activeElement) || (event.shiftKey ? document.activeElement === first : document.activeElement === last)) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus({ preventScroll: true });
        }
      } else if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        onClose();
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (index >= STEPS.length - 1) onClose();
        else onIndex(index + 1);
      } else if (event.key === "ArrowLeft" && index > 0) {
        event.preventDefault();
        event.stopImmediatePropagation();
        onIndex(index - 1);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [index, onClose, onIndex]);

  if (!node || !step || !view) return null;
  const pad = 6;
  const padding = 12;
  const right = view.left + view.width;
  const bottom = view.top + view.height;
  const hole = rect ? {
    top: Math.max(view.top + 2, rect.top - pad),
    left: Math.max(view.left + 2, rect.left - pad),
    bottom: Math.min(bottom - 2, rect.top + rect.height + pad),
    right: Math.min(right - 2, rect.left + rect.width + pad),
  } : null;
  const cardWidth = Math.min(368, Math.max(0, view.width - padding * 2));
  const gap = 12;
  const spaceAbove = hole ? hole.top - view.top - padding - gap : 0;
  const spaceBelow = hole ? bottom - hole.bottom - padding - gap : 0;
  const maxAvailable = Math.max(spaceAbove, spaceBelow);
  const alongside = hole && maxAvailable >= 155;
  const beside = hole && !alongside && right - hole.right - gap - padding >= cardWidth;
  const maxCardHeight = alongside ? maxAvailable : view.height - padding * 2;
  const visibleCardHeight = Math.min(cardHeight + 2, maxCardHeight);
  const placeAbove = spaceBelow < visibleCardHeight && spaceAbove > spaceBelow;
  const cardTop = alongside
    ? placeAbove ? hole.top - gap : hole.bottom + gap
    : view.top + Math.max(padding, (view.height - visibleCardHeight) / 2);
  const cardLeft = view.left + Math.max(padding, Math.min(
    beside ? hole.right + gap - view.left : hole ? hole.left - view.left : (view.width - cardWidth) / 2,
    view.width - cardWidth - padding,
  ));
  const last = index >= STEPS.length - 1;

  return createPortal(
    <div className="fixed inset-0 z-[95]" role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={bodyId} aria-keyshortcuts="Escape ArrowLeft ArrowRight">
      <div className="absolute inset-0" aria-hidden="true" />
      {hole ? (
        <div
          data-tour-spot
          className="pointer-events-none absolute border-2 border-accent/80 transition-all duration-200 ease-out motion-reduce:transition-none"
          style={{ top: hole.top, left: hole.left, width: hole.right - hole.left, height: hole.bottom - hole.top, borderRadius: 16, boxShadow: "0 0 0 9999px rgba(6,6,10,0.74), 0 0 22px rgba(166,135,240,0.28)" }}
        />
      ) : (
        <div className="pointer-events-none absolute inset-0 bg-black/55" />
      )}
      <div
        ref={cardRef}
        data-tour-card
        className="absolute z-10 overflow-auto rounded-3xl border border-line bg-elev p-3 shadow-[var(--shadow)] transition-[top,left] duration-150 ease-out motion-reduce:transition-none sm:p-4"
        style={{ top: cardTop, left: cardLeft, width: cardWidth, maxHeight: maxCardHeight,
          transform: alongside && placeAbove ? "translateY(-100%)" : undefined }}
      >
        <div className="flex items-center gap-2">
          <Compass className="size-4 shrink-0 text-accent" aria-hidden="true" />
          <p className="flex-1 text-[11px] tracking-[0.14em] text-muted uppercase">{ui(lang, "tourLabel")}</p>
          <span className="text-xs tabular-nums text-muted">{fill("{n} / {all}", { n: index + 1, all: STEPS.length })}</span>
          <button ref={dismissRef} type="button" className="press -my-2 -me-2 grid size-11 place-items-center rounded-xl text-muted hover:bg-subtle" onClick={onClose} aria-label={ui(lang, "tourSkip")} title={ui(lang, "tourSkip")}>
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
        <div role="progressbar" aria-label={ui(lang, "tourLabel")} aria-valuemin={0} aria-valuemax={STEPS.length} aria-valuenow={index + 1}
          className="mb-3 mt-2 grid grid-flow-col auto-cols-fr gap-1">
          {STEPS.map((item, i) => <span key={item.target} aria-hidden="true" className={i <= index ? "h-1 rounded-full bg-accent" : "h-1 rounded-full bg-subtle"} />)}
        </div>
        <h2 aria-live="polite" id={titleId} className="mt-1 font-serif text-xl tracking-tight sm:text-2xl">{ui(lang, step.title)}</h2>
        <p id={bodyId} className="mt-1.5 text-sm leading-relaxed text-muted">
          {index === 0 ? (
            <>
              <span className="lg:hidden">{WRITE_NARROW[lang]}</span>
              <span className="hidden lg:inline">{WRITE_WIDE[lang]}</span>
            </>
          ) : step.target === "history" ? HISTORY_BODY[lang] : ui(lang, step.body)}
        </p>
        <div className="mt-3 flex items-center justify-between gap-2">
          {index > 0 ? (
            <button type="button" className="press inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line px-3 text-sm hover:bg-subtle" onClick={() => onIndex(index - 1)}>
              <ArrowLeft className="size-4" aria-hidden="true" /> {ui(lang, "tourBack")}
            </button>
          ) : <span />}
          <button
            type="button"
            className="press inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-accent px-3 text-sm font-medium text-accent-fg"
            onClick={() => (last ? onClose() : onIndex(index + 1))}
          >
            {last ? ui(lang, "tourDone") : ui(lang, "tourNext")}
            {last ? null : <ArrowRight className="size-4" aria-hidden="true" />}
          </button>
        </div>
      </div>
    </div>,
    node,
  );
}
