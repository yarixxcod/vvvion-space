/** The coin beside every price: the same one as in the app. The amount supplies the accessible label. */
export function VubleCoin({ className }: { className?: string }) {
  return (
    <svg width="1.05em" height="1.05em" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false" className={`inline-block shrink-0 align-[-.16em] ${className ?? ""}`}>
      <circle cx="12" cy="12" r="11.5" fill="#8b6fd8" />
      <circle cx="12" cy="12" r="10" fill="#9d84e4" stroke="#c9b9f5" strokeWidth="1" />
      <path d="M7.4 7.8 12 16.6l4.6-8.8" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
export const VubleIcon = VubleCoin;
