import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { fill, ui, type UiKey } from "@/lib/i18n";
import { useLang } from "@/lib/lang";
import type { CircleTab } from "@/lib/places";

type Step = {
  target: string;
  place: CircleTab | null;
  more: boolean;
  title: UiKey;
  body: UiKey;
};

const STEPS: Step[] = [
  { target: "composer", place: null, more: false, title: "tourWriteTitle", body: "tourWriteBody" },
  { target: "history", place: null, more: false, title: "tourHistoryTitle", body: "tourHistoryBody" },
  { target: "circle", place: null, more: false, title: "tourCircleTitle", body: "tourCircleBody" },
  { target: "place-chat", place: "chat", more: false, title: "tourMessagesTitle", body: "tourMessagesBody" },
  { target: "place-feed", place: "feed", more: false, title: "tourFeedTitle", body: "tourFeedBody" },
  { target: "place-play", place: "play", more: false, title: "tourPlayTitle", body: "tourPlayBody" },
  { target: "place-services", place: "services", more: false, title: "tourServicesTitle", body: "tourServicesBody" },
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

function spotOf(name: string): Rect | null {
  const nodes = [...document.querySelectorAll<HTMLElement>(`[data-tour="${name}"]`)];
  for (const node of nodes) {
    const style = getComputedStyle(node);
    if (style.display === "none" || style.visibility === "hidden") continue;
    const box = node.getBoundingClientRect();
    if (box.width < 8 || box.height < 8) continue;
    node.scrollIntoView({ block: "nearest", inline: "nearest" });
    const next = node.getBoundingClientRect();
    return { top: next.top, left: next.left, width: next.width, height: next.height };
  }
  return null;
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
  const [cardHeight, setCardHeight] = useState(190);
  const placeRef = useRef(onPlace);
  placeRef.current = onPlace;
  const [node, setNode] = useState<HTMLElement | null>(null);
  const [rect, setRect] = useState<Rect | null>(null);
  const step = STEPS[index];

  useEffect(() => setNode(document.body), []);

  useEffect(() => {
    if (!node || !cardRef.current) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const observer = new ResizeObserver(([entry]) => {
      const height = entry?.target.getBoundingClientRect().height;
      if (height) setCardHeight(height);
    });
    observer.observe(cardRef.current);
    dismissRef.current?.focus({ preventScroll: true });
    return () => {
      observer.disconnect();
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, [node]);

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
    let dead = false;
    const measure = () => {
      const target = index === 0 && window.matchMedia(NARROW_COMPOSER).matches ? "composer-add" : current.target;
      if (!dead) setRect(spotOf(target) ?? (target !== current.target ? spotOf(current.target) : null));
    };
    measure();
    const timers = [80, 260, 520].map((ms) => window.setTimeout(measure, ms));
    window.addEventListener("resize", measure);
    return () => {
      dead = true;
      timers.forEach((id) => window.clearTimeout(id));
      window.removeEventListener("resize", measure);
    };
  }, [index, open]);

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
        onClose();
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        if (index >= STEPS.length - 1) onClose();
        else onIndex(index + 1);
      } else if (event.key === "ArrowLeft" && index > 0) {
        event.preventDefault();
        onIndex(index - 1);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [index, onClose, onIndex]);

  if (!node || !step) return null;
  const pad = 8;
  const hole = rect
    ? { top: Math.max(8, rect.top - pad), left: Math.max(8, rect.left - pad), width: rect.width + pad * 2, height: rect.height + pad * 2 }
    : null;
  const cardWidth = Math.min(352, window.innerWidth - 24);
  const viewportHeight = window.innerHeight;
  const gap = 12;
  const padding = 12;
  const spaceAbove = hole ? hole.top - padding - gap : 0;
  const spaceBelow = hole ? viewportHeight - (hole.top + hole.height) - padding - gap : 0;
  const maxAvailable = Math.max(spaceAbove, spaceBelow);
  const alongside = hole && maxAvailable >= 144;
  const maxCardHeight = alongside ? maxAvailable : viewportHeight - padding * 2;
  const visibleCardHeight = Math.min(cardHeight, maxCardHeight);
  const placeAbove = spaceBelow < visibleCardHeight && spaceAbove > spaceBelow;
  const cardTop = alongside
    ? placeAbove ? hole.top - gap - visibleCardHeight : hole.top + hole.height + gap
    : Math.max(padding, (viewportHeight - visibleCardHeight) / 2);
  const cardLeft = Math.max(padding, Math.min(hole?.left ?? (window.innerWidth - cardWidth) / 2, window.innerWidth - cardWidth - padding));
  const last = index >= STEPS.length - 1;

  return createPortal(
    <div className="fixed inset-0 z-[95]" role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={bodyId}>
      <div className="absolute inset-0" aria-hidden="true" onClick={onClose} />
      {hole ? (
        <div
          className="pointer-events-none absolute border border-accent/70 transition-all duration-150 ease-out motion-reduce:transition-none"
          style={{ top: hole.top, left: hole.left, width: hole.width, height: hole.height, borderRadius: 18, boxShadow: "0 0 0 9999px rgba(6,6,10,0.72)" }}
        />
      ) : (
        <div className="pointer-events-none absolute inset-0 bg-black/55" />
      )}
      <div
        ref={cardRef}
        className="absolute z-10 overflow-auto rounded-3xl border border-line bg-elev p-3 shadow-[var(--shadow)] transition-[top,left] duration-150 ease-out motion-reduce:transition-none sm:p-4"
        style={{ top: cardTop, left: cardLeft, width: cardWidth, maxHeight: maxCardHeight }}
      >
        <p className="text-[11px] tracking-[0.16em] text-faint uppercase">{fill("{n} / {all}", { n: index + 1, all: STEPS.length })}</p>
        <h2 id={titleId} className="mt-1 font-serif text-xl tracking-tight sm:text-2xl">{ui(lang, step.title)}</h2>
        <p id={bodyId} className="mt-1.5 text-sm leading-relaxed text-muted">
          {index === 0 ? (
            <>
              <span className="lg:hidden">{WRITE_NARROW[lang]}</span>
              <span className="hidden lg:inline">{WRITE_WIDE[lang]}</span>
            </>
          ) : index === 1 ? HISTORY_BODY[lang] : ui(lang, step.body)}
        </p>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 sm:mt-3">
          <button ref={dismissRef} type="button" className="press min-h-11 px-2 text-sm text-faint" onClick={onClose}>
            {ui(lang, "tourSkip")}
          </button>
          <div className="flex gap-2">
            {index > 0 ? (
              <button type="button" className="press min-h-11 rounded-xl border border-line px-3 text-sm" onClick={() => onIndex(index - 1)}>
                {ui(lang, "tourBack")}
              </button>
            ) : null}
            <button
              type="button"
              className="press min-h-11 rounded-xl bg-accent px-3 text-sm font-medium text-accent-fg"
              onClick={() => (last ? onClose() : onIndex(index + 1))}
            >
              {last ? ui(lang, "tourDone") : ui(lang, "tourNext")}
            </button>
          </div>
        </div>
      </div>
    </div>,
    node,
  );
}
