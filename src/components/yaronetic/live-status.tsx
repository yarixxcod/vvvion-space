import { useEffect, useState } from "react";
import { Eye, Search } from "lucide-react";
import { useTx } from "@/lib/lang";

// These phrases describe thinking, not tool execution. Actual web/tool work
// gets its own icon and title from the corresponding stream event.
const thinkingPhases = [
  { ru: "В раздумье", en: "Thinking", kk: "Ойланып жатыр" },
  { ru: "Смотрю внимательнее", en: "Taking a closer look", kk: "Мұқият қарап жатырмын" },
  { ru: "Ищу подход к ответу", en: "Finding an approach", kk: "Жауап беру жолын іздеп жатырмын" },
  { ru: "Собираю мысли в кучку", en: "Gathering my thoughts", kk: "Ойларымды жинақтап жатырмын" },
  { ru: "Сверяю детали", en: "Checking the details", kk: "Егжей-тегжейін салыстырып жатырмын" },
  { ru: "Разворачиваю клубок", en: "Untangling the thread", kk: "Ойдың түйінін тарқатып жатырмын" },
  { ru: "Примеряю объяснение", en: "Trying an explanation on for size", kk: "Түсіндірменің ыңғайын қарап жатырмын" },
  { ru: "Ищу короткий путь к сути", en: "Finding the shortest route to the point", kk: "Мәніне жетер қысқа жол іздеп жатырмын" },
  { ru: "Укладываю всё по полочкам", en: "Putting things in order", kk: "Бәрін реттеп жатырмын" },
  { ru: "Собираю мысль без скотча", en: "Piecing it together, no duct tape", kk: "Ойды скотчсыз құрастырып жатырмын" },
  { ru: "Отделяю главное от шума", en: "Sorting the signal from the noise", kk: "Маңыздысын артық сөзден ажыратып жатырмын" },
  { ru: "Нахожу, с чего начать", en: "Finding a good starting point", kk: "Неден бастарымды ойлап жатырмын" },
  { ru: "Делаю сложное понятнее", en: "Making the tricky bit clearer", kk: "Күрделіні түсінікті етіп жатырмын" },
  { ru: "Привожу мысли в порядок. Без совещания", en: "Organizing my thoughts. No meeting required", kk: "Ойларымды реттеп жатырмын. Жиналыссыз" },
  { ru: "Собираю пазл без коробки", en: "Doing the puzzle without the box", kk: "Пазлды қорапсыз құрастырып жатырмын" },
  { ru: "Смотрю на вопрос под другим углом", en: "Looking at it from another angle", kk: "Сұраққа басқа қырынан қарап жатырмын" },
  { ru: "Ищу формулировку без канцелярита", en: "Finding the words, minus the jargon", kk: "Ойды ресми сөздерсіз жеткізудің жолын іздеп жатырмын" },
  { ru: "Распутываю мысль, а не наушники", en: "Untangling a thought, not my headphones", kk: "Құлаққапты емес, ойдың түйінін тарқатып жатырмын" },
  { ru: "Ловлю мысль за хвост", en: "Catching a thought by the tail", kk: "Ойды құйрығынан ұстап алмақпын" },
  { ru: "Подбираю слова, а не отговорки", en: "Finding words, not excuses", kk: "Сылтау емес, лайық сөз іздеп жатырмын" },
] as const;

export function ThinkingStatus() {
  const tx = useTx();
  const [phase, setPhase] = useState(0);
  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const root = document.documentElement;
    // Keep the initial status consistent; shuffle the other phrases per reply
    // so even short waits show variety, with no repeat within the first cycle.
    const order = Array.from({ length: thinkingPhases.length - 1 }, (_, i) => i + 1);
    for (let i = order.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    order.push(0);
    let next = 0;
    const timer = window.setInterval(() => {
      if (document.hidden || media.matches || root.classList.contains("vv-reduce-motion") || root.classList.contains("vv-lowend")) return;
      setPhase(order[next]);
      next = (next + 1) % order.length;
    }, 3_200);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <p className="vv-chat-thinking" role="status" aria-atomic="true">
      <span className="sr-only">{tx(thinkingPhases[0])}</span>
      {phase % 4 === 1 ? <Eye className="vv-chat-thinking-mark" aria-hidden="true" focusable="false" /> :
        phase % 4 === 2 ? <Search className="vv-chat-thinking-mark" aria-hidden="true" focusable="false" /> :
        <svg className="vv-chat-thinking-mark" aria-hidden="true" viewBox="0 0 28 28" fill="currentColor" focusable="false">
          <path className="vv-chat-thinking-star" d="M10 5.5c1.55 6.5 2.8 7.75 9.3 9.3-6.5 1.55-7.75 2.8-9.3 9.3-1.55-6.5-2.8-7.75-9.3-9.3 6.5-1.55 7.75-2.8 9.3-9.3Z" />
          <path className="vv-chat-thinking-star vv-chat-thinking-star-small" d="M21.2 2c.96 4 1.74 4.78 5.74 5.74-4 .96-4.78 1.74-5.74 5.74-.96-4-1.74-4.78-5.74-5.74 4-.96 4.78-1.74 5.74-5.74Z" />
        </svg>}
      <span data-thinking-copy="" aria-hidden="true">{tx(thinkingPhases[phase] ?? thinkingPhases[0])}</span>
    </p>
  );
}
