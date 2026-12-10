import { toast } from "sonner";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { createPortal } from "react-dom";
import { Check, ChevronDown, ChevronRight, Cpu, Crown, Flame, LockKeyhole, X, Zap } from "lucide-react";
import { cn } from "@/lib/utils";
import { haptic } from "@/lib/haptic";
import { pushBackLayer } from "@/lib/app-back";
import { useLang } from "@/lib/lang";
import { ui } from "@/lib/i18n";
import { benchContext, benchRating, benchRelease, ratingSourceLabel } from "@/lib/ai/bench-rating";
import { benchModelOptions, type ModelOrder, type ModelPlan } from "@/lib/ai/bench-selector";
import { useAiBenchCatalog } from "@/lib/ai/use-bench-catalog";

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
  benchmark = false,
  onLocked,
  triggerLabel,
  settings,
}: {
  id: string;
  value: string;
  options: ModelOption[];
  onChange: (value: string) => void;
  plain?: boolean;
  benchmark?: boolean;
  onLocked?: () => void;
  triggerLabel?: string;
  settings?: { badge?: string; desktop?: boolean };
}) {
  const lang = useLang();
  const labels = {
    ru: { search: "Найти модель", unavailable: "Нет модели", empty: "Модели не найдены", subscription: "нужна подписка", premium: "Доступно с подпиской VVVion Premium" },
    en: { search: "Find a model", unavailable: "No model available", empty: "No models found", subscription: "subscription required", premium: "Available with VVVion Premium" },
    kk: { search: "Үлгіні іздеу", unavailable: "Үлгі жоқ", empty: "Үлгілер табылмады", subscription: "жазылым қажет", premium: "VVVion Premium жазылымымен қолжетімді" },
  }[lang];
  const filterText = {
    ru: { order: "Сортировка", plan: "Доступ", strength: "По силе", context: "По контексту", newest: "По новизне", all: "Все модели", free: "Без Premium", premium: "Только Premium", score: "Рейтинг", source: "Данные", unknown: "Нет данных для сортировки", stale: "сохранённые данные" },
    en: { order: "Sort by", plan: "Access", strength: "Benchmark rank", context: "Context length", newest: "Release date", all: "All models", free: "No Premium required", premium: "Premium only", score: "Score", source: "Model data", unknown: "No ranking data available", stale: "cached data" },
    kk: { order: "Сұрыптау", plan: "Қолжетімділік", strength: "Рейтинг бойынша", context: "Мәтін көлемі", newest: "Шыққан күні", all: "Барлық модель", free: "Premium қажет емес", premium: "Тек Premium", score: "Рейтинг", source: "Үлгі деректері", unknown: "Сұрыптау деректері жоқ", stale: "сақталған деректер" },
  }[lang];
  const popularLabel = { ru: "Топ‑3 за 14 дней", en: "Top 3 over 14 days", kk: "14 күндегі үздік 3" }[lang];
  const [open, setOpen] = useState(false);
  const [narrow, setNarrow] = useState(false);
  const asSheet = narrow || Boolean(settings);
  const [query, setQuery] = useState("");
  const [order, setOrder] = useState<ModelOrder>("strength");
  const [plan, setPlan] = useState<ModelPlan>("all");
  const { data: catalog, loading, error } = useAiBenchCatalog(open && benchmark);
  const bench = useMemo(() => new Map(catalog?.models.map(model => [model.id, model])), [catalog]);
  const numeric = useMemo(() => new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }), [lang]);
  const shown = useMemo(() => benchModelOptions(options, bench, {
    order: benchmark ? order : undefined, plan: benchmark ? plan : "all", query,
  }), [options, bench, benchmark, order, plan, query]);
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
    if (!open || asSheet) return;
    function onDoc(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", onDoc);
    return () => document.removeEventListener("pointerdown", onDoc);
  }, [open, asSheet]);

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
    if (settings) return (
      <button id={id} type="button" disabled className="cs-context-row">
        <span className="cs-context-icon"><Cpu aria-hidden="true" /></span>
        <span className="cs-context-main"><span className="cs-context-label">{ui(lang, "composerModel")}</span><strong>{labels.unavailable}</strong></span>
      </button>
    );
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
    if (triggerLabel || settings) root.current?.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
  }

  const settingsClass = cn("min-w-0 w-full rounded-xl border border-line-strong bg-bg px-2 text-xs text-fg",
    narrow ? "h-11" : "h-9");
  const list = (
    <div ref={listRef} className="flex min-h-0 flex-col">
      {benchmark ? (
        <div className="grid shrink-0 grid-cols-2 gap-2 px-1 pb-1 text-xs">
          <label className="grid min-w-0 gap-1 text-muted">
            <span>{filterText.order}</span>
            <select value={order} className={settingsClass} onChange={event => setOrder(event.target.value as ModelOrder)}>
              <option value="strength">{filterText.strength}</option>
              <option value="context">{filterText.context}</option>
              <option value="newest">{filterText.newest}</option>
            </select>
          </label>
          <label className="grid min-w-0 gap-1 text-muted">
            <span>{filterText.plan}</span>
            <select value={plan} className={settingsClass} onChange={event => setPlan(event.target.value as ModelPlan)}>
              <option value="all">{filterText.all}</option>
              <option value="free">{filterText.free}</option>
              <option value="premium">{filterText.premium}</option>
            </select>
          </label>
          <p className="col-span-2 px-1 text-xs text-muted">
            {filterText.source}: <Link to="/ai-bench" search={{ lang }} onClick={(event) => {
              if (!event.defaultPrevented && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
                setOpen(false);
              }
            }}
              className="text-accent underline underline-offset-2">VVVion AI Bench</Link>
            {!loading && !options.some(item => {
              const model = bench.get(item.value);
              return order === "strength" ? benchRating(model) != null
                : order === "context" ? benchContext(model) != null : benchRelease(model);
            }) ? " · " + filterText.unknown : (error || catalog?.source.stale) ? " · " + filterText.stale : null}
          </p>
        </div>
      ) : null}
      {options.length > 8 ? (
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          type="search"
          placeholder={labels.search}
          className="mb-1 h-10 w-full rounded-xl border border-line-strong bg-bg px-3 text-sm outline-none"
          aria-label={labels.search}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              listRef.current?.querySelector<HTMLElement>("[role='option']")?.focus();
            }
          }}
        />
      ) : null}
      <div className={cn("min-h-0 overflow-y-auto overscroll-contain", narrow ? "max-h-[54dvh]" : "max-h-[16rem]")}
        role="listbox" aria-labelledby={id} id={`${id}-options`}>
      {shown.length === 0 ? (
        <p className="px-3 py-4 text-center text-sm text-muted" role="status">
          {labels.empty}
        </p>
      ) : null}
      {shown.map((item) => {
        const selected = item.value === current.value;
        const data = benchmark ? bench.get(item.value) : undefined;
        const rating = benchRating(data);
        const context = benchContext(data);
        const releaseDate = benchRelease(data);
        const detail = order === "strength" && rating ? `${filterText.score}: ${numeric.format(rating.value)} · ${ratingSourceLabel(rating.source)}`
          : order === "context" && context != null ? `${filterText.context}: ${numeric.format(context)}`
          : order === "newest" && releaseDate ? releaseDate : "";
        return (
          <button
            key={item.value}
            type="button"
            role="option"
            aria-selected={selected}
            aria-label={`${item.label}${item.popular ? " · " + popularLabel : ""}${item.premium ? " · VVVion Premium" : ""}${item.locked ? " · " + labels.subscription : ""}${detail ? " · " + detail : ""}`}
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
              {detail || item.hint ? (
                <span className="block truncate text-xs text-muted">{detail || item.hint}</span>
              ) : null}
            </span>
            {item.locked ? <LockKeyhole className="size-4 shrink-0 text-accent" /> : null}
            {selected ? <Check className="size-4 shrink-0" /> : null}
          </button>
        );
      })}
      </div>
    </div>
  );

  return (
    <div ref={root} className="relative w-full min-w-0">
      <button
        id={id}
        type="button"
        title={triggerLabel ?? `${current.label}${current.popular ? " · " + popularLabel : ""}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? `${id}-options` : undefined}
        className={cn(
          settings ? "press cs-context-row" : "press inline-flex w-full min-w-0 items-center gap-1.5 text-left text-sm",
          !settings && (triggerLabel ? "min-h-11 rounded-xl border border-line px-3 font-semibold hover:bg-subtle" : plain
            ? "h-12 rounded-2xl px-2 hover:bg-subtle"
            : "rounded-xl border border-line bg-elev px-3"),
          !settings && !triggerLabel && !plain && (narrow ? "min-h-14" : "h-10"),
        )}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        {settings ? <>
          <span className="cs-context-icon">
            {modelIcon(current.icon) ? <img src={modelIcon(current.icon)} alt="" /> : <Cpu aria-hidden="true" />}
          </span>
          <span className="cs-context-main">
            <span className="cs-context-label">{ui(lang, "composerModel")}</span>
            <strong>{current.label}</strong>
          </span>
          {settings.badge ? <span className="cs-context-badge"><Zap aria-hidden="true" /><span>{settings.badge}</span></span> : null}
          <ChevronRight aria-hidden="true" className="cs-chevron" />
        </> : <>
        <span className="inline-flex min-w-0 flex-1 items-center gap-2">
          {!triggerLabel && modelIcon(current.icon) ? (
            <img
              src={modelIcon(current.icon)}
              alt=""
              className="size-4 shrink-0 rounded object-cover"
            />
          ) : null}
          <span className="min-w-0 flex-1 truncate">{triggerLabel ?? current.label}</span>
        </span>
        {!triggerLabel && current.popular ? <Flame role="img" aria-label={popularLabel} className="size-4 shrink-0 text-accent" /> : null}
        {!triggerLabel && current.premium ? (
          <Crown aria-label="VVVion Premium" className="size-4 shrink-0 text-accent" />
        ) : null}
        <ChevronDown
          className={cn("size-4 shrink-0 text-muted transition", open && "rotate-180")}
        />
        </>}
      </button>
      {open && !asSheet ? (
        <div
          style={{ background: "var(--elev)" }}
          className={cn("vv-enter absolute bottom-full left-0 z-30 mb-1 max-h-[min(26rem,75dvh)] min-w-[16rem] max-w-[80vw] overflow-y-auto rounded-2xl border border-line bg-elev p-1 shadow-[var(--shadow)]",
            benchmark ? "w-[21rem]" : "w-max")}
        >
          {list}
        </div>
      ) : null}
      {open && asSheet && typeof document !== "undefined"
        ? createPortal(
            <div
              data-dc-nested={settings?.desktop ? "" : undefined}
              className={settings ? cn("vv-sheet-scrim cs-scrim cs-scrim--nested", settings.desktop && "dc-model-scrim") : "vv-sheet-scrim fixed inset-0 z-[80] flex items-end"}
              onClick={() => { setOpen(false); if (settings) root.current?.querySelector("button")?.focus({ preventScroll: true }); }}
            >
              <div
                className={settings ? cn("vv-sheet vv-enter cs-panel cs-model-popup", settings.desktop && "dc-model-picker") : "vv-sheet vv-enter max-h-[82dvh] w-full overflow-y-auto px-2 pt-2"}
                data-cs-model-popup={settings ? "" : undefined}
                role={settings ? "dialog" : undefined}
                aria-modal={settings ? true : undefined}
                aria-label={settings ? ui(lang, "composerModel") : undefined}
                onClick={(event) => event.stopPropagation()}
                onKeyDown={settings ? (event) => {
                  if (event.key !== "Tab") return;
                  const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled),a[href],input:not(:disabled),select:not(:disabled),[tabindex="0"]'));
                  const edge = event.shiftKey ? items[0] : items.at(-1);
                  if (edge && document.activeElement === edge) {
                    event.preventDefault();
                    (event.shiftKey ? items.at(-1) : items[0])?.focus();
                  }
                } : undefined}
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
                {settings ? <div className="cs-header">
                  <h2>{ui(lang, "composerModel")}</h2>
                  <button type="button" className="press cs-close" aria-label={ui(lang, "close")} onClick={() => {
                    setOpen(false);
                    root.current?.querySelector("button")?.focus({ preventScroll: true });
                  }}><X aria-hidden="true" /></button>
                </div> : null}
                {list}
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
