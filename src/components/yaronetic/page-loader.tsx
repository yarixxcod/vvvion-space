import { useTx } from "@/lib/lang";
import { cn } from "@/lib/utils";

export function LoaderMark({ className, label }: { className?: string; label?: string }) {
  const tx = useTx();
  return (
    <span className={cn("vv-loader", className)} role="status">
      <span className="sr-only">{label ?? tx({ en: "Loading…", ru: "Загрузка…", kk: "Жүктелуде…" })}</span>
      <i aria-hidden="true" />
      <i aria-hidden="true" />
      <i aria-hidden="true" />
    </span>
  );
}

/** Section loader sits in the same first content slot; compact is for inline panels. */
export function PageLoader({ compact = false, className, label }: { compact?: boolean; className?: string; label?: string }) {
  return (
    <div className={cn("grid w-full shrink-0 place-items-center", compact ? "min-h-12 py-2" : "h-40", className)} data-page-loader={compact ? "inline" : "section"}>
      <LoaderMark className={compact ? "vv-loader-sm" : "size-8"} label={label} />
    </div>
  );
}
