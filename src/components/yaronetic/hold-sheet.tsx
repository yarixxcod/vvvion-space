import {copyText} from "@/lib/copy-text";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { pushBackLayer } from "@/lib/app-back";
import { useLongPress } from "@/lib/gestures/use-long-press";

export function HoldSheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const [node, setNode] = useState<HTMLElement | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => setNode(document.body), []);
  useEffect(() => pushBackLayer(() => closeRef.current()), []);
  useEffect(() => {
    if(!node)return;
    window.getSelection()?.removeAllRanges();
    const previous=document.activeElement instanceof HTMLElement?document.activeElement:null;
    const key=(event:KeyboardEvent)=>{if(event.key==="Escape")closeRef.current();};
    window.addEventListener("keydown",key);
    return()=>{window.removeEventListener("keydown",key);previous?.focus();};
  },[node]);
  if (!node) return null;
  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/50 sm:items-center sm:p-3" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} className="message-action-sheet w-full max-w-lg rounded-t-3xl sm:rounded-3xl border border-line bg-elev px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]" onClick={(event) => event.stopPropagation()}>
        <p className="px-2 pb-2 text-center text-xs text-faint">{title}</p>
        {children}
      </div>
    </div>,
    node,
  );
}

export function Holdable({ text, className, children, onReport, onLike, liked }: { text: string; className?: string; children: ReactNode; onReport?: () => void; onLike?: () => void; liked?: boolean }) {
  const [open, setOpen] = useState(false);
  const hold = useLongPress(() => {
    if (window.getSelection()?.toString()) return;
    if (text.trim() || onReport || onLike) setOpen(true);
  });
  return (
    <>
      <div
        className={className}
        onPointerDown={hold.onPointerDown}
        onPointerMove={hold.onPointerMove}
        onPointerUp={hold.onPointerUp}
        onPointerCancel={hold.onPointerCancel}
        onContextMenu={hold.onContextMenu}
      >
        {children}
      </div>
      {open ? (
        <HoldSheet title="Сообщение" onClose={() => setOpen(false)}>
          <button
            type="button"
            className="press flex min-h-12 w-full items-center rounded-2xl px-3 text-left text-base"
            onClick={() => {
              void copyText(text);
              setOpen(false);
            }}
          >
            Копировать
          </button>
          {onLike ? (
            <button
              type="button"
              className="press flex min-h-12 w-full items-center rounded-2xl px-3 text-left text-base"
              onClick={() => {
                setOpen(false);
                onLike();
              }}
            >
              {liked ? "Убрать лайк" : "Нравится"}
            </button>
          ) : null}
          {onReport ? (
            <button
              type="button"
              className="press flex min-h-12 w-full items-center rounded-2xl px-3 text-left text-base"
              onClick={() => {
                setOpen(false);
                onReport();
              }}
            >
              Пожаловаться
            </button>
          ) : null}
        </HoldSheet>
      ) : null}
    </>
  );
}
