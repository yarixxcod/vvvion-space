import { useEffect, useRef, useState } from "react";

/** The only animated coin: pause offscreen, when a sheet covers it, or in a background tab. */
export function BankCoin({ paused = false }: { paused?: boolean }) {
  const stage = useRef<HTMLDivElement>(null);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    const node = stage.current;
    if (!node || paused || typeof IntersectionObserver === "undefined") return;
    let inView = false;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setRunning(inView && !document.hidden && !motion.matches);
    const observer = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      sync();
    }, { threshold: 0.2 });
    observer.observe(node);
    document.addEventListener("visibilitychange", sync);
    motion.addEventListener?.("change", sync);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", sync);
      motion.removeEventListener?.("change", sync);
    };
  }, [paused]);

  return (
    <div ref={stage} className="vv-bank-coin-stage" aria-hidden="true">
      <div className="vv-bank-coin-disc" data-spin={running && !paused ? "on" : "off"}>
        <span className="vv-bank-coin-rim" />
        <img className="vv-bank-coin-front" src="/images/vuble/front.svg" width="120" height="120" alt="" decoding="async" />
        <img className="vv-bank-coin-back" src="/images/vuble/back.svg" width="120" height="120" alt="" decoding="async" />
      </div>
    </div>
  );
}
