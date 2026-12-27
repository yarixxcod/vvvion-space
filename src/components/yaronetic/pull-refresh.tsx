import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "@tanstack/react-router";
import { RefreshCw } from "lucide-react";
import { mayPull, PULL_ENOUGH, pullable, pullOf, REFRESH_EVENT } from "@/lib/pull-refresh";
import { useTx } from "@/lib/lang";
import "./pull-refresh.css";

/**
 * A pull down at the very top opens the page anew with fresh data. Music, calls and the sign-in live above it and go on.
 * Ordinary scrolling never remounts anything, and a page with a text being written is not touched.
 */
export function PullRefresh({ children }: { children: ReactNode }) {
  const tx = useTx();
  const router = useRouter();
  const [round, setRound] = useState(0);
  const [busy, setBusy] = useState(false);
  const mark = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!window.matchMedia("(pointer: coarse)").matches) return;
    let from: { x: number; y: number } | null = null, pull = 0, live = false, working = false;
    const show = (value: number, ready = false) => {
      const node = mark.current;
      if (!node) return;
      node.style.setProperty("--pull", `${value}px`);
      node.style.setProperty("--turn", `${value * 2.6}deg`);
      node.toggleAttribute("data-on", value > 4);
      node.toggleAttribute("data-ready", ready);
    };
    const start = (event: TouchEvent) => {
      const touch = event.touches[0];
      from = !working && event.touches.length === 1 && touch && pullable(window.location.pathname) && mayPull(event.target) ? { x: touch.clientX, y: touch.clientY } : null;
      live = false; pull = 0;
    };
    const move = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (!from || !touch) return;
      const dx = touch.clientX - from.x, dy = touch.clientY - from.y;
      if (!live) {
        if (Math.abs(dx) < 10 && Math.abs(dy) < 14) return;
        // Up or sideways is somebody else's gesture; so is what another list has already taken.
        if (dy <= 0 || Math.abs(dx) > dy * 0.7 || event.defaultPrevented || !mayPull(event.target)) { from = null; return; }
        live = true;
      }
      if (event.cancelable) event.preventDefault();
      const next = pullOf(dy);
      if (pull < PULL_ENOUGH && next >= PULL_ENOUGH) navigator.vibrate?.(8);
      pull = next;
      show(pull, pull >= PULL_ENOUGH);
    };
    const end = () => {
      if (!live) { from = null; return; }
      from = null; live = false;
      if (pull < PULL_ENOUGH) { show(0); return; }
      working = true;
      setBusy(true);
      show(58);
      window.dispatchEvent(new Event(REFRESH_EVENT));
      void Promise.allSettled([router.invalidate(), new Promise((done) => setTimeout(done, 500))]).then(() => {
        setRound((now) => now + 1);
        setTimeout(() => { working = false; setBusy(false); show(0); }, 250);
      });
    };
    const drop = () => { if (live) show(0); from = null; live = false; };
    document.addEventListener("touchstart", start, { passive: true });
    document.addEventListener("touchmove", move, { passive: false });
    document.addEventListener("touchend", end);
    document.addEventListener("touchcancel", drop);
    return () => {
      document.removeEventListener("touchstart", start);
      document.removeEventListener("touchmove", move);
      document.removeEventListener("touchend", end);
      document.removeEventListener("touchcancel", drop);
    };
  }, [router]);
  return (
    <div className="flex min-h-dvh w-full flex-col">
      <div ref={mark} className="pr-mark" data-busy={busy || undefined} role="status">
        <span aria-hidden="true"><RefreshCw /></span>
        {busy ? <span className="sr-only">{tx({ ru: "Обновляю", en: "Refreshing", kk: "Жаңартылуда" })}</span> : null}
      </div>
      <Fragment key={round}>{children}</Fragment>
    </div>
  );
}
