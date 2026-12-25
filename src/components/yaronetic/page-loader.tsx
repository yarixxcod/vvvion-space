import { useEffect, useId, useState } from "react";
import { useTx } from "@/lib/lang";
import { cn } from "@/lib/utils";
import "./page-loader.css";

const copy = { en: "Loading…", ru: "Загрузка…", kk: "Жүктелуде…" };
const SLOW_MS = 9_000;
const slowCopy = {
  ru: "Загрузка затянулась. Возможно, связь слабая.",
  en: "This is taking longer than usual. The connection may be weak.",
  kk: "Жүктеу ұзаққа созылды. Байланыс нашар болуы мүмкін.",
};

/** Two orbits around a glowing core. The colours are those of the theme; only transforms move, so it costs almost nothing. */
function Orbit({ compact }: { compact?: boolean }) {
  const id = useId();
  return (
    <span className={cn("vv-orbit-mark", compact && "vv-orbit-mark--compact")} aria-hidden="true">
      <span className="vv-orbit-halo" />
      <svg className="vv-orbit-outer" viewBox="0 0 128 128" fill="none" focusable="false">
        <defs><linearGradient id={id} x1="64" y1="10" x2="114" y2="44" gradientUnits="userSpaceOnUse"><stop stopColor="currentColor" stopOpacity="0" /><stop offset="1" stopColor="currentColor" /></linearGradient></defs>
        <circle cx="64" cy="64" r="54" stroke="currentColor" strokeOpacity=".2" strokeWidth={compact ? 5 : 1.4} />
        <path d="M64 10A54 54 0 0 1 114 44" stroke={`url(#${id})`} strokeWidth={compact ? 9 : 2.6} strokeLinecap="round" />
        <circle cx="114" cy="44" r={compact ? 9 : 3.8} fill="currentColor" />
      </svg>
      {compact ? null : <svg className="vv-orbit-inner" viewBox="0 0 128 128" fill="none" focusable="false">
        <ellipse cx="64" cy="64" rx="40" ry="18" transform="rotate(-32 64 64)" stroke="currentColor" strokeOpacity=".42" strokeWidth="1.5" />
        <circle cx="97.9" cy="42.8" r="3" fill="currentColor" />
      </svg>}
      <span className="vv-orbit-core" />
    </span>
  );
}

export function LoaderMark({ className, label }: { className?: string; label?: string }) {
  const tx = useTx();
  return (
    <span className={cn("vv-orbit-inline", className)} role="status">
      <span className="sr-only">{label ?? tx(copy)}</span>
      <Orbit compact />
    </span>
  );
}

/** A page or content panel needs space; nested rows and menus use the compact form. */
export function PageLoader({ compact = false, fill = false, className, label }: {
  compact?: boolean;
  fill?: boolean;
  className?: string;
  label?: string;
}) {
  const tx = useTx();
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (compact) return;
    const timer = window.setTimeout(() => setSlow(true), SLOW_MS);
    return () => window.clearTimeout(timer);
  }, [compact]);
  return (
    <div className={cn("vv-page-loader", className)} data-page-loader={compact ? "inline" : "section"} data-loader-fill={fill || undefined}>
      <div role="status" aria-atomic="true" className="vv-page-loader__status">
        <Orbit compact={compact} />
        {!compact ? <span aria-hidden="true" className="vv-page-loader__wordmark">VVVion</span> : null}
        <span className={compact ? "sr-only" : "vv-page-loader__label"}>{slow ? tx(slowCopy) : label ?? tx(copy)}</span>
        {!compact ? <span aria-hidden="true" className="vv-page-loader__line"><i /></span> : null}
      </div>
      {slow ? (
        <button type="button" className="press vv-page-loader__retry" onClick={() => window.location.reload()}>
          {tx({ ru: "Обновить страницу", en: "Refresh the page", kk: "Бетті жаңарту" })}
        </button>
      ) : null}
    </div>
  );
}

export function ViewportLoader() {
  return <PageLoader className="vv-page-loader--viewport" />;
}
