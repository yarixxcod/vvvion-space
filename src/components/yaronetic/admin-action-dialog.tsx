import { useEffect, useRef, type ReactNode } from "react";
import { ShieldAlert } from "lucide-react";
import { pushBackLayer } from "@/lib/app-back";
import { useTx } from "@/lib/lang";

/** Native modal semantics, initial focus on Cancel, and no action on Escape. */
export function AdminActionDialog({ title, children, confirmLabel, danger = false, onCancel, onConfirm }: {
  title: string;
  children: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const tx = useTx();
  useEffect(() => pushBackLayer(onCancel), [onCancel]);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog ref={ref} aria-label={title}
      onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onCancel(); } }}
      onCancel={(event) => { event.preventDefault(); onCancel(); }}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-3xl border border-line bg-elev p-5 text-fg shadow-[var(--shadow)] backdrop:bg-black/55">
      <ShieldAlert className={danger ? "mb-3 size-6 text-danger" : "mb-3 size-6 text-accent"} aria-hidden="true" />
      <h2 className="text-lg font-semibold">{title}</h2>
      <div className="mt-2 break-words text-sm text-muted">{children}</div>
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <button type="button" autoFocus className="press min-h-11 rounded-xl border border-line px-4 text-sm" onClick={onCancel}>
          {tx({ ru: "Отмена", en: "Cancel", kk: "Бас тарту" })}
        </button>
        <button type="button" className={danger ? "press min-h-11 rounded-xl border border-danger/50 px-4 text-sm font-semibold text-danger" : "press min-h-11 rounded-xl bg-accent px-4 text-sm font-semibold text-accent-fg"} onClick={onConfirm}>
          {confirmLabel ?? tx({ ru: "Подтвердить", en: "Confirm", kk: "Растау" })}
        </button>
      </div>
    </dialog>
  );
}
