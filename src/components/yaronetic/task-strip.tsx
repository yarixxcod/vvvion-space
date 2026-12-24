import { ChevronRight, Square } from "lucide-react";
import { Spinner } from "@/components/yaronetic/spinner";
import { stopAgentTask } from "@/components/yaronetic/use-agent-task";
import { useLang, useTx } from "@/lib/lang";
import type { TaskSummary } from "@/lib/ai/tasks/types";
import "./agent-task.css";

const word = (task: TaskSummary, tx: ReturnType<typeof useTx>) => ({
  queued: tx({ ru: "В очереди", en: "Queued", kk: "Кезекте" }), running: tx({ ru: "Работает", en: "Working", kk: "Жұмыс істеуде" }),
  waiting: tx({ ru: "Ждёт ответа", en: "Needs an answer", kk: "Жауап күтуде" }), done: tx({ ru: "Готово", en: "Done", kk: "Дайын" }),
  failed: tx({ ru: "Не закончено", en: "Not finished", kk: "Аяқталмады" }), stopped: tx({ ru: "Остановлено", en: "Stopped", kk: "Тоқтатылды" }),
}[task.status]);

/** A job that goes on in another chat is one tap away. */
export function TaskStrip({ tasks, chatId, onOpen }: { tasks: TaskSummary[]; chatId: string | null; onOpen: (chatId: string) => void }) {
  const tx = useTx();
  const other = tasks.filter((task) => task.chatId !== chatId);
  const first = other.find((task) => task.status === "waiting") ?? other[0];
  if (!first) return null;
  return (
    <button type="button" className="press tk-strip" data-state={first.status} onClick={() => onOpen(first.chatId)}>
      {first.status === "waiting" ? <span className="tk-strip-dot" aria-hidden="true" /> : <Spinner className="size-4" />}
      <span className="tk-strip-text"><strong>{word(first, tx)}</strong> {first.title}</span>
      <span className="tabular-nums">{other.length > 1 ? `+${other.length - 1}` : first.total ? `${first.done}/${first.total}` : ""}</span>
      <ChevronRight aria-hidden="true" />
    </button>
  );
}

export function TaskList({ tasks, onOpen }: { tasks: TaskSummary[]; onOpen: (chatId: string) => void }) {
  const tx = useTx();
  const lang = useLang();
  if (!tasks.length) return <p className="tk-hint px-1.5 pb-3">{tx({ ru: "Заданий пока нет. Включи «Агент» в меню «+» и опиши, что нужно сделать.", en: "No jobs yet. Turn on Agent in the + menu and describe what you need.", kk: "Әзірге тапсырма жоқ. «+» мәзірінен «Агент» режимін қосып, не керегін жаз." })}</p>;
  return (
    <ul className="tk-list">{tasks.map((task) => {
      const open = task.status === "queued" || task.status === "running" || task.status === "waiting";
      return <li key={task.id}>
        <button type="button" className="press tk-list-main" onClick={() => onOpen(task.chatId)}>
          <span className="tk-title">{task.title}</span>
          <span className="tk-status" data-state={task.status}>{word(task, tx)}{task.total ? ` · ${task.done}/${task.total}` : ""} · {new Date(task.createdAt).toLocaleString(lang === "kk" ? "kk-KZ" : lang === "en" ? "en-GB" : "ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
        </button>
        {open ? <button type="button" className="press tk-stop" aria-label={tx({ ru: "Остановить задание", en: "Stop the job", kk: "Тапсырманы тоқтату" })} onClick={() => void stopAgentTask(task.id)}><Square aria-hidden="true" className="fill-current" /></button> : null}
      </li>;
    })}</ul>
  );
}
