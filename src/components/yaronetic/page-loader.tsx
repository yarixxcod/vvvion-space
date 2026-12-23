import { useEffect, useState } from "react";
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

function Orbit({ compact }: { compact?: boolean }) {
  return (
    <svg className={cn("vv-orbit-mark", compact && "vv-orbit-mark--compact")} viewBox="0 0 100 100" aria-hidden="true" focusable="false">
      <circle cx="50" cy="50" r="36" fill="none" stroke="currentColor" strokeWidth="1.8" opacity=".34" />
      <circle cx="50" cy="50" r="23" fill="none" stroke="currentColor" strokeWidth="1.6" opacity=".4" />
      <g className="vv-orbit-mark__glint">
        <path d="M57.49 14.79 A36 36 0 0 1 73.14 22.42" fill="none" stroke="currentColor" strokeWidth="2.45" strokeLinecap="round" opacity=".48" />
        <path d="M73.14 22.42 A36 36 0 0 1 86 50" fill="none" stroke="currentColor" strokeWidth="2.45" strokeLinecap="round" opacity=".9" />
        <circle cx="86" cy="50" r="3.25" fill="currentColor" />
      </g>
      <circle className="vv-orbit-mark__core" cx="50" cy="50" r="7.25" fill="currentColor" />
    </svg>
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
