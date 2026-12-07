import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Info, MoreHorizontal, X } from "lucide-react";
import { sizeLabel } from "@/components/yaronetic/upload-meter";
import { pushBackLayer } from "@/lib/app-back";
import { useLang, useTx } from "@/lib/lang";
import { uiLocale } from "@/lib/ui-format";

function formatOf(name: string, mime: string, fallback: string): string {
  const clean = mime.toLowerCase().split(";")[0]?.trim() ?? "";
  if (clean && clean !== "application/octet-stream") return clean;
  const dot = name.lastIndexOf(".");
  if (dot > 0 && name.length - dot <= 8) return name.slice(dot + 1).toUpperCase();
  return fallback;
}

function whenOf(value: string, locale: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(locale, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function Sheet({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  const [node, setNode] = useState<HTMLElement | null>(null);
  useEffect(() => setNode(document.body), []);
  useEffect(() => pushBackLayer(onClose), [onClose]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);
  if (!node) return null;
  return createPortal(
    <div className="vv-sheet-scrim fixed inset-0 z-[120] flex items-end justify-center sm:items-center sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className="vv-sheet w-full max-w-md px-3 pt-2"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-line-strong sm:hidden" />
        {children}
      </div>
    </div>,
    node,
  );
}

export type FileAction = {
  label: string;
  icon: ReactNode;
  onClick: () => void;
  disabled?: boolean;
};

export function FileMenu({
  label,
  facts,
  actions,
}: {
  label: string;
  facts?: { name: string; mime: string; bytes: number; createdAt: string; server?: string };
  actions: FileAction[];
}) {
  const locale = uiLocale(useLang());
  const tx = useTx();
  const more = tx({ ru: "Ещё", en: "More", kk: "Қосымша" });
  const close = tx({ ru: "Закрыть", en: "Close", kk: "Жабу" });
  const aboutFile = tx({ ru: "О файле", en: "File details", kk: "Файл туралы" });
  const [open, setOpen] = useState(false);
  const [about, setAbout] = useState(false);
  return (
    <>
      <button type="button" className="press grid size-9 shrink-0 place-items-center rounded-xl text-muted" aria-label={more} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
        <MoreHorizontal className="size-4" />
      </button>
      {open ? (
        <Sheet label={label} onClose={() => setOpen(false)}>
          <div className="mb-1 flex items-center justify-between px-1.5">
            <p className="text-[11px] font-medium tracking-[0.16em] text-faint uppercase">{more}</p>
            <button type="button" className="press grid size-9 place-items-center rounded-xl text-muted" aria-label={close} onClick={() => setOpen(false)}>
              <X className="size-4" />
            </button>
          </div>
          {facts ? (
            <button
              type="button"
              className="flex min-h-12 w-full items-center gap-3 rounded-2xl px-1.5 text-left text-sm hover:bg-subtle"
              onClick={() => {
                setOpen(false);
                setAbout(true);
              }}
            >
              <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-subtle text-muted">
                <Info className="size-4" />
              </span>
              <span className="min-w-0 flex-1 truncate font-medium">{aboutFile}</span>
            </button>
          ) : null}
          {actions.map((action) => (
            <button
              key={action.label}
              type="button"
              disabled={action.disabled}
              className="flex min-h-12 w-full items-center gap-3 rounded-2xl px-1.5 text-left text-sm enabled:hover:bg-subtle disabled:text-faint"
              onClick={() => {
                setOpen(false);
                action.onClick();
              }}
            >
              <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-subtle text-muted">{action.icon}</span>
              <span className="min-w-0 flex-1 truncate font-medium">{action.label}</span>
            </button>
          ))}
        </Sheet>
      ) : null}
      {about && facts ? (
        <Sheet label={aboutFile} onClose={() => setAbout(false)}>
          <div className="mb-1 flex items-center justify-between px-1.5">
            <p className="text-[11px] font-medium tracking-[0.16em] text-faint uppercase">{aboutFile}</p>
            <button type="button" className="press grid size-9 place-items-center rounded-xl text-muted" aria-label={close} onClick={() => setAbout(false)}>
              <X className="size-4" />
            </button>
          </div>
          <p className="px-1.5 text-sm font-medium break-words">{facts.name}</p>
          <dl className="mt-3 space-y-2 px-1.5 pb-2 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="text-faint">{tx({ ru: "Формат", en: "Format", kk: "Пішімі" })}</dt>
              <dd className="min-w-0 truncate text-right">{formatOf(facts.name, facts.mime, tx({ ru: "файл", en: "file", kk: "файл" }))}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-faint">{tx({ ru: "Вес", en: "Size", kk: "Өлшемі" })}</dt>
              <dd className="tabular-nums">{sizeLabel(facts.bytes)}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-faint">{tx({ ru: "Загружен", en: "Uploaded", kk: "Жүктелген күні" })}</dt>
              <dd className="text-right">{whenOf(facts.createdAt, locale)}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-faint">{tx({ ru: "Сервер", en: "Server", kk: "Сервер" })}</dt>
              <dd className="min-w-0 truncate text-right">{facts.server || tx({ ru: "Этот сайт", en: "This site", kk: "Осы сайт" })}</dd>
            </div>
          </dl>
        </Sheet>
      ) : null}
    </>
  );
}
