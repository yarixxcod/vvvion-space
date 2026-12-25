import { cn } from "@/lib/utils";

/** The small form of the page loader for buttons and rows: the same orbit with its satellite. The text next to it carries the meaning. */
export function Spinner({ className }: { className?: string }) {
  return (
    <svg className={cn("vv-spin", className)} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="9" opacity=".25" />
      <path d="M12 3a9 9 0 0 1 8.6 6.4" />
      <circle cx="20.6" cy="9.4" r="1.6" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="2.4" fill="currentColor" stroke="none" />
    </svg>
  );
}
