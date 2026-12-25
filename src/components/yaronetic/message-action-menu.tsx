import * as Popover from "@radix-ui/react-popover";
import { Ellipsis } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { useTx } from "@/lib/lang";
import { isApp } from "@/lib/app-bridge";
import { pushBackLayer } from "@/lib/app-back";
import { useLongPress } from "@/lib/gestures/use-long-press";
import { cn } from "@/lib/utils";

function interactive(target: EventTarget) {
  return target instanceof Element && Boolean(target.closest("a,button,input,textarea,select,[contenteditable=true],[role=button],video,audio,[data-long-press-skip]"));
}

export function MessageAction({ className, danger, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { danger?: boolean }) {
  return <button {...props} type={props.type ?? "button"} className={cn("press flex min-h-11 w-full items-center gap-2.5 rounded-xl px-3 py-1 text-start text-sm hover:bg-subtle disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0", danger && "text-danger", className)} />;
}

export function MessageActionMenu({ body, bodyClassName, footer, align = "start", disabled = false, quiet = false, onOpenChange, children }: {
  body: ReactNode;
  quiet?: boolean;
  bodyClassName?: string;
  footer?: ReactNode;
  align?: "start" | "end";
  disabled?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: (close: () => void) => ReactNode;
}) {
  const tx = useTx();
  const title = tx({ ru: "Действия с сообщением", en: "Message actions", kk: "Хабарлама әрекеттері" });
  const [open, setOpen] = useState(false);
  const [point, setPoint] = useState<{ x: number; y: number } | null>(null);
  const down = useRef<{ x: number; y: number } | null>(null);
  const eatHeldClick = useRef(false);
  const touchPointer = useRef(false);
  const pointAnchor = useMemo(() => point
    ? { current: { getBoundingClientRect: () => new DOMRect(point.x, point.y, 1, 1) } }
    : null, [point]);
  function change(next: boolean) {
    if (disabled && next) return;
    setOpen(next);
    if (!next) {
      eatHeldClick.current = false;
      setPoint(null);
    }
    onOpenChange?.(next);
  }
  const close = () => change(false);
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => { if (open) return pushBackLayer(() => closeRef.current()); }, [open]);
  const hold = useLongPress(() => {
    if (!window.getSelection()?.toString() && down.current) {
      eatHeldClick.current = true;
      setPoint(down.current);
      change(true);
    }
  });
  const cancelRef = useRef(hold.onPointerCancel);
  cancelRef.current = hold.onPointerCancel;
  useEffect(() => () => cancelRef.current(), []);
  return <Popover.Root open={open && !disabled} onOpenChange={change}>
    {pointAnchor ? <Popover.Anchor virtualRef={pointAnchor} /> : null}
    <div data-quiet={quiet || undefined} className={cn("flex max-w-full min-w-0 flex-col", align === "end" ? "items-end" : "items-start")}>
      <div className={cn("max-w-full min-w-0", bodyClassName)}
          onPointerDown={event => {
            if (event.isPrimary) {
              eatHeldClick.current = false;
              touchPointer.current = event.pointerType === "touch" || event.pointerType === "pen";
            }
            if (disabled || !event.isPrimary || interactive(event.target)) return;
            down.current = { x: event.clientX, y: event.clientY };
            hold.onPointerDown(event);
          }}
          onClickCapture={event => {
            // Mobile browsers can emit a click when the finger leaves a long press.
            if (!eatHeldClick.current) return;
            eatHeldClick.current = false;
            event.preventDefault();
            event.stopPropagation();
          }}
          onPointerMove={hold.onPointerMove} onPointerUp={hold.onPointerUp} onPointerCancel={hold.onPointerCancel} onPointerLeave={hold.onPointerCancel}
          onContextMenu={event => {
            if (disabled || interactive(event.target) || window.getSelection()?.toString()) return;
            // Mobile browsers own the selection menu. Keep the app's hold and desktop mouse menu.
            const pointerType = (event.nativeEvent as PointerEvent).pointerType;
            if (!isApp() && (touchPointer.current || pointerType === "touch" || pointerType === "pen" ||
                window.matchMedia("(hover: none) and (pointer: coarse)").matches)) return;
            event.preventDefault();
            hold.onPointerCancel();
            if (!open) {
              // Keyboard context-menu events may not carry pointer coordinates.
              setPoint(event.clientX || event.clientY ? { x: event.clientX, y: event.clientY } : null);
              change(true);
            }
          }}>{body}</div>
      {(!disabled && !quiet) || footer ? <div className={cn("flex max-w-full flex-wrap items-center gap-x-1", align === "end" && "justify-end")}>
        {footer}
        {!disabled && !quiet ? <Popover.Trigger type="button" aria-label={title} title={title} className="press inline-grid size-11 shrink-0 place-items-center rounded-full text-muted hover:bg-subtle">
          <Ellipsis className="size-4" aria-hidden="true" />
        </Popover.Trigger> : null}
      </div> : null}
      {!disabled && quiet ? <Popover.Trigger type="button" aria-label={title} title={title} data-message-more className="press inline-grid size-11 shrink-0 place-items-center rounded-full text-muted hover:bg-subtle">
          <Ellipsis className="size-4" aria-hidden="true" />
        </Popover.Trigger> : null}
    </div>
    {!disabled ? <Popover.Portal>
      <Popover.Content data-message-actions aria-label={title} side="bottom" align={point ? "start" : align} sideOffset={6} collisionPadding={10} onEscapeKeyDown={event => event.stopPropagation()}
        className="z-[120] max-h-[min(20rem,var(--radix-popover-content-available-height))] w-60 max-w-[calc(100vw-1.25rem)] overflow-y-auto overscroll-contain rounded-2xl border border-line bg-elev p-1.5 text-fg shadow-[var(--shadow)]">
        {children(close)}
      </Popover.Content>
    </Popover.Portal> : null}
  </Popover.Root>;
}
