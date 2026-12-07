import { useEffect, useState } from "react";
import { Eye, Search } from "lucide-react";
import { useTx } from "@/lib/lang";

// These phrases describe thinking, not tool execution. Actual web/tool work
// gets its own icon and title from the corresponding stream event.
const thinkingPhases = [
  { ru: "В раздумье", en: "Thinking", kk: "Ойланып жатыр" },
  { ru: "Смотрю внимательнее", en: "Taking a closer look", kk: "Мұқият қарап жатырмын" },
  { ru: "Ищу подход к ответу", en: "Finding an approach", kk: "Жауап беру жолын іздеп жатырмын" },
] as const;

export function ThinkingStatus() {
  const tx = useTx();
  const [phase, setPhase] = useState(0);
  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const root = document.documentElement;
    const timer = window.setInterval(() => {
      if (document.hidden || media.matches || root.classList.contains("vv-reduce-motion") || root.classList.contains("vv-lowend")) return;
      setPhase(value => (value + 1) % thinkingPhases.length);
    }, 3_200);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <p className="vv-chat-thinking" role="status" aria-atomic="true">
      <span className="sr-only">{tx(thinkingPhases[0])}</span>
      {phase === 1 ? <Eye className="vv-chat-thinking-mark" aria-hidden="true" focusable="false" /> :
        phase === 2 ? <Search className="vv-chat-thinking-mark" aria-hidden="true" focusable="false" /> :
        <svg className="vv-chat-thinking-mark" aria-hidden="true" viewBox="0 0 28 28" fill="currentColor" focusable="false">
          <path className="vv-chat-thinking-star" d="M10 5.5c1.55 6.5 2.8 7.75 9.3 9.3-6.5 1.55-7.75 2.8-9.3 9.3-1.55-6.5-2.8-7.75-9.3-9.3 6.5-1.55 7.75-2.8 9.3-9.3Z" />
          <path className="vv-chat-thinking-star vv-chat-thinking-star-small" d="M21.2 2c.96 4 1.74 4.78 5.74 5.74-4 .96-4.78 1.74-5.74 5.74-.96-4-1.74-4.78-5.74-5.74 4-.96 4.78-1.74 5.74-5.74Z" />
        </svg>}
      <span data-thinking-copy="" aria-hidden="true">{tx(thinkingPhases[phase] ?? thinkingPhases[0])}</span>
    </p>
  );
}
