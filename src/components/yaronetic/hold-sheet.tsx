import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { pushBackLayer } from "@/lib/app-back";

export function HoldSheet({ title, onClose, children, above = false }: { title: string; onClose: () => void; children: ReactNode; /** Over the full-screen player. */ above?: boolean }) {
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
    <div className={`fixed inset-0 ${above ? "z-[95]" : "z-[80]"} flex items-end justify-center vv-sheet-scrim sm:items-center sm:p-3`} onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} className="vv-sheet message-action-sheet w-full max-w-lg px-3 pt-3" onClick={(event) => event.stopPropagation()}>
        <p className="px-2 pb-2 text-center text-xs text-faint">{title}</p>
        {children}
      </div>
    </div>,
    node,
  );
}
