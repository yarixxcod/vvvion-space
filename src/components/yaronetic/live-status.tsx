import { useTx } from "@/lib/lang";

export function ThinkingStatus() {
  const tx = useTx();
  return (
    <p className="vv-chat-thinking" role="status" aria-atomic="true">
      <svg className="vv-chat-thinking-mark" aria-hidden="true" viewBox="0 0 28 28" fill="currentColor" focusable="false">
        <path className="vv-chat-thinking-star" d="M10 5.5c1.55 6.5 2.8 7.75 9.3 9.3-6.5 1.55-7.75 2.8-9.3 9.3-1.55-6.5-2.8-7.75-9.3-9.3 6.5-1.55 7.75-2.8 9.3-9.3Z" />
        <path className="vv-chat-thinking-star vv-chat-thinking-star-small" d="M21.2 2c.96 4 1.74 4.78 5.74 5.74-4 .96-4.78 1.74-5.74 5.74-.96-4-1.74-4.78-5.74-5.74 4-.96 4.78-1.74 5.74-5.74Z" />
      </svg>
      <span>{tx({ ru: "В раздумье", en: "Thinking", kk: "Ойланып жатыр" })}</span>
    </p>
  );
}
