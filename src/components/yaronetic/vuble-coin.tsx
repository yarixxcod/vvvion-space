/** Static Vuble monogram from the branded coin pack. The amount supplies the accessible label. */
export function VubleIcon({ className }: { className?: string }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true" focusable="false" className={className}>
      <circle cx="8" cy="8" r="6.75" stroke="currentColor" strokeWidth="1.35" />
      <path d="M4.6 5.1L8 11.4L11.4 5.1" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M5.7 7.6H8.4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  );
}
