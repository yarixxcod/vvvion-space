import { Activity, RefreshCw } from "lucide-react";
import type { ReactNode } from "react";
import { useTx } from "@/lib/lang";

export function ChatBusyCard({
  onRetry,
  modelPicker,
}: {
  onRetry: () => void;
  modelPicker?: ReactNode;
}) {
  const tx = useTx();
  return (
    <aside className="msg-row flex w-full min-w-0 max-w-xl items-start gap-3 rounded-2xl border border-line bg-elev p-3.5 sm:p-4">
      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent/10 text-accent">
        <Activity className="size-[18px]" aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <div role="status" aria-atomic="true">
          <p className="text-sm font-semibold">
            {tx({ ru: "Модель сейчас сильно загружена", en: "This model is busy right now", kk: "Модельге қазір жүктеме көп" })}
          </p>
          <p className="mt-1 text-sm leading-relaxed text-muted">
            {tx({
              ru: "Ответ не пришёл. Выберите другую модель или повторите запрос чуть позже.",
              en: "No reply came through. Choose another model or try again in a moment.",
              kk: "Жауап келмеді. Басқа модельді таңдаңыз немесе сәл кейінірек қайталап көріңіз.",
            })}
          </p>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" onClick={onRetry} className="press inline-flex min-h-11 items-center gap-2 rounded-xl bg-accent/10 px-3 text-left text-sm font-semibold text-accent hover:bg-accent/20">
            <RefreshCw className="size-4 shrink-0" aria-hidden="true" />
            {tx({ ru: "Повторить", en: "Retry", kk: "Қайталау" })}
          </button>
          {modelPicker ? <div className="min-w-0 max-w-full">{modelPicker}</div> : null}
        </div>
      </div>
    </aside>
  );
}
