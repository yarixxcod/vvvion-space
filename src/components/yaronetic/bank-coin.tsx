import { useEffect, useRef, useState, type CSSProperties } from "react";

// A low-poly reeded edge, rather than an image plane behind the two faces.
const EDGE_PANELS = Array.from({ length: 32 }, (_, index) => ({
  "--panel-angle": `${index * 11.25}deg`,
}) as CSSProperties);

/** The only animated coin: pause offscreen, when a sheet covers it, or in a background tab. */
export function BankCoin({ paused = false }: { paused?: boolean }) {
  const stage = useRef<HTMLDivElement>(null);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    const node = stage.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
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
  }, []);

  return (
    <div ref={stage} className="vv-bank-coin-stage" aria-hidden="true">
      <div className="vv-bank-coin-disc" data-spin={running && !paused ? "on" : "off"}>
        {EDGE_PANELS.map((style, index) => <span key={index} className="vv-bank-coin-rim" style={style} />)}
        <img className="vv-bank-coin-front" src="/images/vuble/bank-front.svg" width="200" height="200" alt="" decoding="async" />
        <img className="vv-bank-coin-back" src="/images/vuble/bank-back.svg" width="200" height="200" alt="" decoding="async" />
      </div>
    </div>
  );
}
