import { toast } from "sonner";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Crown, Flame, LockKeyhole } from "lucide-react";
import { cn } from "@/lib/utils";
import { haptic } from "@/lib/haptic";
import { pushBackLayer } from "@/lib/app-back";
import { useLang } from "@/lib/lang";

export type ModelOption = {
  value: string;
  label: string;
  icon?: string;
  hint?: string;
  premium?: boolean;
  popular?: boolean;
  locked?: boolean;
};

function modelIcon(icon?: string) {
  if (!icon || icon.length > 80_000 || !/^data:image\/(png|jpeg|webp);base64,/.test(icon))
    return "";
  return icon;
}

export function ModelMenu({
  id,
  value,
  options,
  onChange,
  plain = false,
  onLocked,
}: {
  id: string;
  value: string;
  options: ModelOption[];
  onChange: (value: string) => void;
  plain?: boolean;
  onLocked?: () => void;
}) {
  const lang = useLang();
  const labels = {
    ru: { search: "Найти модель", unavailable: "Нет модели", empty: "Модели не найдены", subscription: "нужна подписка", premium: "Доступно с подпиской VVVion Premium" },
    en: { search: "Find a model", unavailable: "No model available", empty: "No models found", subscription: "subscription required", premium: "Available with VVVion Premium" },
    kk: { search: "Үлгіні іздеу", unavailable: "Үлгі жоқ", empty: "Үлгілер табылмады", subscription: "жазылым қажет", premium: "VVVion Premium жазылымымен қолжетімді" },
  }[lang];
  const popularLabel = { ru: "Топ‑3 за 14 дней", en: "Top 3 over 14 days", kk: "14 күндегі үздік 3" }[lang];
  const [open, setOpen] = useState(false);
  const [narrow, setNarrow] = useState(false);
  const [query, setQuery] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const startY = useRef(0);
  const startX = useRef(0);
  const startT = useRef(0);
  const dragging = useRef(false);
  const current = options.find((item) => item.value === value) ?? options[0];

  useEffect(() => {
    const media = window.matchMedia("(max-width: 1023px)");
    const apply = () => setNarrow(media.matches);
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, []);

  useEffect(() => {
    if (open) setQuery("");
  }, [open]);

  useEffect(() => {
    if (!open || narrow) return;
    function onDoc(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", onDoc);
    return () => document.removeEventListener("pointerdown", onDoc);
  }, [open, narrow]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        root.current?.querySelector<HTMLElement>("button")?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    const search = listRef.current?.querySelector<HTMLInputElement>(
      'input[type=search]',
    );
    const picked =
      listRef.current?.querySelector<HTMLElement>("[role='option'][aria-selected='true']") ??
      listRef.current?.querySelector<HTMLElement>("[role='option']");
    (search ?? picked)?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    return pushBackLayer(() => setOpen(false));
  }, [open]);

  if (!current) {
    return (
      <button
        id={id}
        type="button"
        disabled
        className="h-9 max-w-[70%] rounded-xl border border-line bg-elev px-3 text-sm text-faint"
      >
        {labels.unavailable}
      </button>
    );
  }

  function move(from: HTMLElement, step: number) {
    const items = [...(listRef.current?.querySelectorAll<HTMLElement>("[role='option']") ?? [])];
    const at = items.indexOf(from);
    const next = items[at + step];
    (next ?? (step < 0 ? items[0] : items[items.length - 1]))?.focus();
  }

  function pick(next: string) {
    if (options.find((item) => item.value === next)?.locked) {
      setOpen(false);
      toast(labels.premium);
      onLocked?.();
      return;
    }
    if (next !== value) haptic("selection");
    onChange(next);
    setOpen(false);
  }

  const shown = options.filter((item) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      item.label.toLowerCase().includes(q) ||
      item.value.toLowerCase().includes(q) ||
      Boolean(item.premium && "vvvion premium премиум".includes(q))
    );
  });

  const list = (
    <div
      ref={listRef}
      className={narrow ? "max-h-[70dvh] overflow-y-auto" : ""}
      role="listbox"
      aria-labelledby={id}
    >
      {options.length > 8 ? (
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          type="search"
          placeholder={labels.search}
          className="mb-1 h-10 w-full rounded-xl border border-line-strong bg-bg px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          aria-label={labels.search}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              listRef.current?.querySelector<HTMLElement>("[role='option']")?.focus();
            }
          }}
        />
      ) : null}
      {shown.length === 0 ? (
        <p className="px-3 py-4 text-center text-sm text-muted" role="status">
          {labels.empty}
        </p>
      ) : null}
      {shown.map((item) => {
        const selected = item.value === current.value;
        return (
          <button
            key={item.value}
            type="button"
            role="option"
            aria-selected={selected}
            aria-label={`${item.label}${item.popular ? " · " + popularLabel : ""}${item.premium ? " · VVVion Premium" : ""}${item.locked ? " · " + labels.subscription : ""}`}
            data-premium={item.premium || undefined}
            className={cn(
              "press flex w-full items-center gap-2 rounded-xl px-3 text-left text-sm",
              narrow ? "min-h-14" : "min-h-10",
              item.premium &&
                "border border-accent/25 bg-gradient-to-r from-accent/15 to-transparent",
              selected ? "bg-subtle" : "hover:bg-subtle",
            )}
            onClick={() => pick(item.value)}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") {
                event.preventDefault();
                move(event.currentTarget, 1);
              } else if (event.key === "ArrowUp") {
                event.preventDefault();
                move(event.currentTarget, -1);
              } else if (event.key === "Home") {
                event.preventDefault();
                listRef.current?.querySelector<HTMLElement>("[role='option']")?.focus();
              } else if (event.key === "End") {
                event.preventDefault();
                const items = listRef.current?.querySelectorAll<HTMLElement>("[role='option']");
                items?.[items.length - 1]?.focus();
              } else if (event.key === "Escape") {
                event.preventDefault();
                setOpen(false);
                root.current?.querySelector<HTMLElement>("button")?.focus();
              } else if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                pick(item.value);
              }
            }}
          >
            {modelIcon(item.icon) ? (
              <img
                src={modelIcon(item.icon)}
                alt=""
                className="size-6 shrink-0 rounded object-cover"
              />
            ) : null}
            <span className="min-w-0 flex-1">
              <span className="flex min-w-0 items-center gap-1.5">
                <span className="min-w-0 break-words">{item.label}</span>
                {item.popular ? <Flame aria-hidden="true" className="size-4 shrink-0 text-accent" /> : null}
              </span>
              {item.premium ? (
                <span className="mt-0.5 inline-flex items-center gap-1 text-xs font-medium text-accent">
                  <Crown className="size-3" />
                  VVVion Premium
                </span>
              ) : null}
              {item.hint ? (
                <span className="block truncate text-xs text-muted">{item.hint}</span>
              ) : null}
            </span>
            {item.locked ? <LockKeyhole className="size-4 shrink-0 text-accent" /> : null}
            {selected ? <Check className="size-4 shrink-0" /> : null}
          </button>
        );
      })}
    </div>
  );

  return (
    <div ref={root} className="relative w-full min-w-0">
      <button
        id={id}
        type="button"
        title={`${current.label}${current.popular ? " · " + popularLabel : ""}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={cn(
          "press inline-flex w-full min-w-0 items-center gap-1.5 text-left text-sm",
          plain
            ? "h-12 rounded-2xl px-2 hover:bg-subtle"
            : "rounded-xl border border-line bg-elev px-3",
          !plain && (narrow ? "min-h-14" : "h-10"),
        )}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        <span className="inline-flex min-w-0 flex-1 items-center gap-2">
          {modelIcon(current.icon) ? (
            <img
              src={modelIcon(current.icon)}
              alt=""
              className="size-4 shrink-0 rounded object-cover"
            />
          ) : null}
          <span className="min-w-0 flex-1 truncate">{current.label}</span>
        </span>
        {current.popular ? <Flame role="img" aria-label={popularLabel} className="size-4 shrink-0 text-accent" /> : null}
        {current.premium ? (
          <Crown aria-label="VVVion Premium" className="size-4 shrink-0 text-accent" />
        ) : null}
        <ChevronDown
          className={cn("size-4 shrink-0 text-muted transition", open && "rotate-180")}
        />
      </button>
      {open && !narrow ? (
        <div
          style={{ background: "var(--elev)" }}
          className="vv-enter absolute bottom-full left-0 z-30 mb-1 max-h-80 w-max min-w-[16rem] max-w-[80vw] overflow-y-auto rounded-2xl border border-line bg-elev p-1 shadow-[var(--shadow)]"
        >
          {list}
        </div>
      ) : null}
      {open && narrow && typeof document !== "undefined"
        ? createPortal(
            <div
              className="fixed inset-0 z-[80] flex items-end bg-black/45"
              onClick={() => setOpen(false)}
            >
              <div
                style={{ background: "var(--elev)" }}
                className="vv-enter w-full rounded-t-3xl border border-line bg-elev px-2 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[var(--shadow)]"
                onClick={(event) => event.stopPropagation()}
              >
                <div
                  className="mb-2 flex touch-none justify-center py-2"
                  onPointerDown={(event) => {
                    if (event.button !== 0) return;
                    try {
                      event.currentTarget.setPointerCapture(event.pointerId);
                    } catch {
                      /* ignore */
                    }
                    startY.current = event.clientY;
                    startX.current = event.clientX;
                    startT.current = performance.now();
                    dragging.current = true;
                  }}
                  onPointerUp={(event) => {
                    if (!dragging.current) return;
                    dragging.current = false;
                    const dy = event.clientY - startY.current;
                    const dx = event.clientX - startX.current;
                    const dt = Math.max(1, performance.now() - startT.current);
                    if (Math.abs(dx) > 24) return;
                    if (dy > 96 && (dy / dt > 0.4 || dy > 160)) setOpen(false);
                  }}
                  onPointerCancel={() => {
                    dragging.current = false;
                  }}
                >
                  <span className="h-1.5 w-10 rounded-full bg-line" />
                </div>
                {list}
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
