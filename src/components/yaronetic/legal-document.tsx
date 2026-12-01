import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { useLang } from "@/lib/lang";

export function LegalDocument({ html, date }: { html: string; date?: string | null }) {
  return (
    <article className="legal-document">
      {date ? <time className="text-xs text-faint" dateTime={date}>{date.slice(0, 10)}</time> : null}
      <div dangerouslySetInnerHTML={{ __html: html }} />
    </article>
  );
}

export function LegalDialog({ title, html, date, onClose }: {
  title: string; html: string; date: string | null; onClose: () => void;
}) {
  const closeLabel = { ru: "Закрыть", en: "Close", kk: "Жабу" }[useLang()];
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return (
    <dialog ref={dialog} onClose={onClose} aria-label={title} className="legal-dialog text-fg">
      <div className="sticky top-0 flex items-center justify-between gap-2 border-b border-line bg-elev px-4 py-2">
        <span className="text-sm font-medium">{title}</span>
        <button type="button" className="press grid size-10 place-items-center rounded-xl hover:bg-subtle" onClick={onClose} aria-label={closeLabel}>
          <X aria-hidden="true" className="size-4" />
        </button>
      </div>
      <div className="px-5 py-4 sm:px-7"><LegalDocument html={html} date={date} /></div>
    </dialog>
  );
}
