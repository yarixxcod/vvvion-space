import { useState, type ReactNode } from "react";
import { AlarmClock, BrainCircuit, CloudSun, Music2, Coins, Send, CalendarDays, CalendarPlus, Calculator, Check, ChevronDown, Clock, FileSearch, FileText, FolderPlus, Globe, HelpCircle, Image as ImageIcon, PenLine, Plug, Presentation, Search, ShieldCheck, Shuffle, UserRound, Users, X } from "lucide-react";
import { Spinner } from "@/components/yaronetic/spinner";
import { useTx } from "@/lib/lang";
import type { TaskStep } from "@/lib/ai/tasks/types";
import "./agent-task.css";

type Tx = ReturnType<typeof useTx>;
export type RailStep = Pick<TaskStep, "id" | "tool" | "detail" | "status" | "ms" | "note" | "links" | "image"> & { title: string; children?: RailStep[] };

export function stepTitle(tool: string, tx: Tx): string {
  switch (tool) {
    case "think": return tx({ ru: "Обдумывает следующий шаг", en: "Thinking about the next step", kk: "Келесі қадамды ойлап жатыр" });
    case "web_search": return tx({ ru: "Поиск в интернете", en: "Web search", kk: "Интернеттен іздеу" });
    case "fetch_url": return tx({ ru: "Чтение страницы", en: "Reading a page", kk: "Бетті оқу" });
    case "run_helpers": return tx({ ru: "Помощники", en: "Helpers", kk: "Көмекшілер" });
    case "helper": return tx({ ru: "Помощник", en: "Helper", kk: "Көмекші" });
    case "calculate": return tx({ ru: "Расчёт", en: "Calculation", kk: "Есептеу" });
    case "generate_image": return tx({ ru: "Рисунок", en: "Drawing", kk: "Сурет салу" });
    case "my_files": case "my_folders": return tx({ ru: "Поиск на Диске", en: "Looking on Disk", kk: "Дискіден іздеу" });
    case "read_my_file": return tx({ ru: "Чтение файла", en: "Reading a file", kk: "Файлды оқу" });
    case "save_files": return tx({ ru: "Сохранение проекта", en: "Saving the project", kk: "Жобаны сақтау" });
    case "save_my_text": case "write_my_file": case "edit_my_file": return tx({ ru: "Сохранение файла", en: "Saving a file", kk: "Файлды сақтау" });
    case "make_documents": return tx({ ru: "Сборка документов", en: "Building documents", kk: "Құжаттарды құрастыру" });
    case "create_my_folder": return tx({ ru: "Новая папка", en: "New folder", kk: "Жаңа қалта" });
    case "calendar_create": return tx({ ru: "Событие в календаре", en: "Calendar event", kk: "Күнтізбедегі оқиға" });
    case "calendar_list": case "calendar_search": case "calendar_free": return tx({ ru: "Просмотр календаря", en: "Checking the calendar", kk: "Күнтізбені қарау" });
    case "calendar_update": return tx({ ru: "Изменение события", en: "Changing an event", kk: "Оқиғаны өзгерту" });
    case "calendar_delete": return tx({ ru: "Удаление события", en: "Deleting an event", kk: "Оқиғаны жою" });
    case "message_friend": return tx({ ru: "Сообщение другу", en: "Message to a friend", kk: "Досқа хабарлама" });
    case "alarm_set": return tx({ ru: "Будильник или таймер", en: "Alarm or timer", kk: "Оятқыш не таймер" });
    case "alarm_list": return tx({ ru: "Просмотр будильников", en: "Checking the alarms", kk: "Оятқыштарды қарау" });
    case "alarm_off": return tx({ ru: "Выключение будильника", en: "Turning the alarm off", kk: "Оятқышты өшіру" });
    case "weather": return tx({ ru: "Погода", en: "Weather", kk: "Ауа райы" });
    case "exchange_rates": return tx({ ru: "Курс валют", en: "Exchange rate", kk: "Валюта бағамы" });
    case "play_music": return tx({ ru: "Музыка", en: "Music", kk: "Музыка" });
    case "search_vvvion": return tx({ ru: "Поиск в VVVion", en: "Search in VVVion", kk: "VVVion ішінен іздеу" });
    case "memory_save": return tx({ ru: "Запоминает", en: "Remembering", kk: "Есте сақтау" });
    case "memory_forget": return tx({ ru: "Забывает", en: "Forgetting", kk: "Ұмыту" });
    case "send_web_image": return tx({ ru: "Картинка из интернета", en: "Picture from the web", kk: "Интернеттегі сурет" });
    case "switch_model": return tx({ ru: "Модель занята, продолжает другая", en: "The model is busy, another one goes on", kk: "Модель бос емес, басқасы жалғастырады" });
    case "wait_provider": return tx({ ru: "Ждёт очереди у провайдера", en: "Waiting for the provider", kk: "Провайдердің кезегін күтуде" });
    case "ask_user": return tx({ ru: "Вопрос тебе", en: "A question for you", kk: "Саған сұрақ" });
    case "review": return tx({ ru: "Проверка результата", en: "Checking the result", kk: "Нәтижені тексеру" });
    case "write_answer": return tx({ ru: "Пишет итог", en: "Writing the result", kk: "Қорытынды жазу" });
    default: return /^m\d+_/.test(tool) || tool === "mcp" ? tx({ ru: "Подключённый сервис", en: "Connected service", kk: "Қосылған қызмет" }) : tool;
  }
}

function icon(tool: string) {
  if (tool === "web_search" || tool === "search_vvvion") return Search;
  if (tool === "play_music") return Music2;
  if (tool === "weather") return CloudSun;
  if (tool === "exchange_rates") return Coins;
  if (tool.startsWith("alarm_")) return AlarmClock;
  if (tool === "message_friend") return Send;
  if (tool === "fetch_url") return Globe;
  if (tool === "run_helpers") return Users;
  if (tool === "helper") return UserRound;
  if (tool === "calculate") return Calculator;
  if (tool === "generate_image" || tool === "send_web_image") return ImageIcon;
  if (tool === "my_files" || tool === "my_folders" || tool === "read_my_file") return FileSearch;
  if (tool === "create_my_folder") return FolderPlus;
  if (tool === "save_files" || tool === "save_my_text" || tool === "write_my_file" || tool === "edit_my_file") return FileText;
  if (tool === "make_documents") return Presentation;
  if (tool === "calendar_create") return CalendarPlus;
  if (tool.startsWith("calendar_")) return CalendarDays;
  if (tool === "switch_model") return Shuffle;
  if (tool === "wait_provider") return Clock;
  if (tool === "ask_user") return HelpCircle;
  if (tool === "review" || tool === "artifact_verify") return ShieldCheck;
  if (tool === "write_answer") return PenLine;
  if (tool === "think" || tool === "plan" || tool.startsWith("memory_")) return BrainCircuit;
  if (/^m\d+_/.test(tool)) return Plug;
  return Check;
}

export function spent(ms: number, tx: Tx): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds} ${tx({ ru: "с", en: "s", kk: "с" })}`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes} ${tx({ ru: "мин", en: "min", kk: "мин" })}${seconds % 60 && minutes < 10 ? ` ${seconds % 60} ${tx({ ru: "с", en: "s", kk: "с" })}` : ""}`;
}

function noteText(step: RailStep, tx: Tx): string {
  const note = step.note ?? "";
  if (!note) return "";
  if (step.tool === "web_search" && /^\d+$/.test(note)) return note === "0" ? tx({ ru: "ничего не нашлось", en: "nothing found", kk: "ештеңе табылмады" }) : tx({ ru: `источников: ${note}`, en: `sources: ${note}`, kk: `дереккөз: ${note}` });
  if (note === "declined") return tx({ ru: "отменено тобой", en: "declined by you", kk: "сен бас тарттың" });
  if (note === "interrupted") return tx({ ru: "прервано перезапуском", en: "interrupted by a restart", kk: "қайта іске қосу үзді" });
  return note;
}

function Row({ step, last }: { step: RailStep; last: boolean }) {
  const tx = useTx();
  const Icon = icon(step.tool);
  const busyInside = step.children?.some((item) => item.status === "running");
  const [open, setOpen] = useState<boolean | null>(null);
  const extra = Boolean(step.links?.length || step.image || step.children?.length || (step.detail && step.detail.length > 60) || (step.note && step.note.length > 40));
  // Helpers open by themselves while they work, unless the reader closed them.
  const shown = open ?? Boolean(busyInside || step.image);
  const note = noteText(step, tx);
  const head: ReactNode = <>
    <span className="sl-text">
      <span className="sl-title">{step.title}</span>
      {step.detail ? <span className="sl-detail" data-open={shown || undefined}>{step.detail}</span> : null}
      {note ? <span className="sl-note" data-open={shown || undefined}>{note}</span> : null}
    </span>
    <span className="sl-side">
      {step.ms !== undefined && step.ms >= 1000 ? <span className="tabular-nums">{spent(step.ms, tx)}</span> : null}
      {extra ? <ChevronDown aria-hidden="true" data-open={shown || undefined} /> : null}
    </span>
  </>;
  return (
    <li className="sl-step" data-status={step.status} data-last={last || undefined}>
      <span className="sl-mark" aria-hidden="true">
        {step.status === "running" ? <Spinner className="sl-spin" /> : null}
        {step.status === "error" ? <X /> : <Icon />}
      </span>
      <div className="sl-body">
        {extra ? <button type="button" className="sl-row" aria-expanded={shown} onClick={() => setOpen(!shown)}>{head}</button> : <div className="sl-row">{head}</div>}
        {shown && step.image ? <img className="sl-image" src={step.image} alt={step.detail || ""} loading="lazy" decoding="async" /> : null}
        {shown && step.links?.length ? (
          <ul className="sl-links">
            {step.links.map((link) => <li key={link.url}><a href={link.url} target="_blank" rel="noopener noreferrer nofollow"><Globe aria-hidden="true" /><span>{link.title}</span></a></li>)}
          </ul>
        ) : null}
        {shown && step.children?.length ? <StepRail steps={step.children} /> : null}
      </div>
    </li>
  );
}

/** One line per action: what it was, on what, how it ended and how long it took. */
export function StepRail({ steps }: { steps: RailStep[] }) {
  return <ol className="sl-rail">{steps.map((step, index) => <Row key={step.id} step={step} last={index === steps.length - 1} />)}</ol>;
}

export function railOf(steps: readonly TaskStep[], tx: Tx, parent?: string): RailStep[] {
  return steps.filter((step) => step.parent === parent).map((step) => {
    const children = step.tool === "run_helpers" || step.tool === "helper" ? railOf(steps, tx, step.id) : [];
    return { ...step, title: step.tool === "helper" && step.detail ? step.detail : stepTitle(step.tool, tx), detail: step.tool === "helper" || step.tool === "run_helpers" ? undefined : step.detail, ...(children.length ? { children } : {}) };
  });
}
