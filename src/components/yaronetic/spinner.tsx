import { cn } from "@/lib/utils";

/** The small form of the page loader for buttons and rows. The text next to it carries the meaning. */
export function Spinner({ className }: { className?: string }) {
  return (
    <svg className={cn("vv-spin", className)} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="9" opacity=".28" />
      <path d="M12 3a9 9 0 0 1 9 9" />
    </svg>
  );
}
