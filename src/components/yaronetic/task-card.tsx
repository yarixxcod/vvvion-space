import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { ArrowUpRight, CalendarPlus, Check, ChevronDown, CircleSlash, FileText, Folder, Play, ShieldQuestion, Square } from "lucide-react";
import { toast } from "sonner";
import { ImageModelForm } from "@/components/yaronetic/image-model-form";
import { railOf, spent, stepTitle, StepRail } from "@/components/yaronetic/step-rail";
import { announceTasks, useAgentTask } from "@/components/yaronetic/use-agent-task";
import { useLang, useTx } from "@/lib/lang";
import type { TaskAnswer, TaskQuestion, TaskView } from "@/lib/ai/tasks/types";
import "./agent-task.css";

const FilePreview = lazy(() => import("./chat-file-preview"));
type Tx = ReturnType<typeof useTx>;

const reason = (code: string, tx: Tx) => ({
  busy: tx({ ru: "Провайдеры просят подождать: слишком много запросов. Сделанное сохранено, продолжите чуть позже.", en: "The providers ask to wait: too many requests. The work so far is saved, continue a little later.", kk: "Провайдерлер күтуді сұрайды: сұрау тым көп. Жасалғаны сақталды, сәл кейін жалғастырыңыз." }),
  provider: tx({ ru: "Модель несколько раз не ответила. Сделанное сохранено.", en: "The model did not answer several times. The work so far is saved.", kk: "Модель бірнеше рет жауап бермеді. Жасалғаны сақталды." }),
  empty: tx({ ru: "Модель вернула пустой ответ. Сделанное сохранено.", en: "The model returned an empty reply. The work so far is saved.", kk: "Модель бос жауап қайтарды. Жасалғаны сақталды." }),
  context: tx({ ru: "Задание не помещается в память этой модели. Раздели его на части или выбери другую модель.", en: "The job does not fit into this model's memory. Split it or choose another model.", kk: "Тапсырма бұл модельдің жадына сыймайды. Бөліңіз немесе басқа модель таңдаңыз." }),
  denied: tx({ ru: "Провайдер модели отказался выполнять этот запрос.", en: "The model provider declined this request.", kk: "Модель провайдері бұл сұраудан бас тартты." }),
  model: tx({ ru: "Эта модель больше недоступна. Дай задание другой.", en: "This model is no longer available. Give the job to another one.", kk: "Бұл модель енді қолжетімсіз. Басқа модельге беріңіз." }),
  time: tx({ ru: "Работа шла дольше 25 минут и приостановлена.", en: "The job ran for more than 25 minutes and was paused.", kk: "Жұмыс 25 минуттан асып, тоқтатылды." }),
  crashed: tx({ ru: "Работа прервалась из-за сбоя.", en: "The job was interrupted by a failure.", kk: "Жұмыс ақауға байланысты үзілді." }),
}[code] ?? tx({ ru: "Задание остановилось.", en: "The job stopped.", kk: "Тапсырма тоқтады." }));

function Ring({ done, total, state }: { done: number; total: number; state: TaskView["status"] }) {
  const length = 2 * Math.PI * 15;
  const share = total ? done / total : 0;
  const live = state === "running" || state === "queued";
  return (
    <span className="tk-ring" data-state={state} aria-hidden="true">
      <svg viewBox="0 0 36 36">
        <circle cx="18" cy="18" r="15" />
        {live && !total ? <path className="vv-spin" style={{ transformOrigin: "18px 18px" }} d="M18 3a15 15 0 0 1 15 15" />
          : <circle className="tk-ring-on" cx="18" cy="18" r="15" strokeDasharray={length} strokeDashoffset={length * (1 - (state === "done" ? 1 : share))} transform="rotate(-90 18 18)" />}
      </svg>
      <span>{state === "done" ? <Check /> : state === "waiting" ? "?" : state === "failed" || state === "stopped" ? <CircleSlash /> : total ? `${done}/${total}` : ""}</span>
    </span>
  );
}

function Clock({ from, tx }: { from: number; tx: Tx }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 1_000); return () => window.clearInterval(timer); }, []);
  return <span className="tabular-nums">{spent(now - from, tx)}</span>;
}

/** 2026-12-26T15:00 → 26 декабря, 15:00. The time stays exactly as the agent wrote it. */
function readable(line: string, lang: string) {
  return line.replace(/(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?/g, (_all, year: string, month: string, day: string, time?: string, zone?: string) => {
    const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day))).toLocaleDateString(lang === "kk" ? "kk-KZ" : lang === "en" ? "en-GB" : "ru-RU", { day: "numeric", month: "long", timeZone: "UTC" });
    return `${date}${time ? `, ${time}` : ""}${zone ? ` (${zone === "Z" ? "UTC" : `UTC${zone}`})` : ""}`;
  });
}

function QuestionForm({ question, busy, onAnswer }: { question: TaskQuestion; busy: boolean; onAnswer: (answer: TaskAnswer) => void }) {
  const tx = useTx();
  const lang = useLang();
  const [text, setText] = useState("");
  if (question.kind === "image_model") return (
    <ImageModelForm key={question.id} busy={busy} prompt={question.prompt} options={question.options}
      title={tx({ ru: "Какой моделью нарисовать?", en: "Which model should draw it?", kk: "Қай модельмен салайын?" })}
      onPick={(choice) => onAnswer({ questionId: question.id, choice })} onCancel={() => onAnswer({ questionId: question.id, choice: "no" })} />
  );
  if (question.kind === "approve") return (
    <div className="tk-form">
      <div className="tk-form-head">
        <span className="tk-form-icon" aria-hidden="true">{question.tool.startsWith("calendar_") ? <CalendarPlus /> : <ShieldQuestion />}</span>
        <div className="min-w-0">
          <p className="tk-form-title">{/^(?:calendar_|memory_|message_friend|search_vvvion)/.test(question.tool) ? tx({ ru: "Разрешить это действие?", en: "Allow this action?", kk: "Бұл әрекетке рұқсат бересіз бе?" })
            : question.tool === "mcp" ? tx({ ru: "Отправить это в подключённый сервис?", en: "Send this to the connected service?", kk: "Мұны қосылған қызметке жіберейін бе?" })
            : question.tool === "generate_image" ? tx({ ru: "Нарисовать картинку?", en: "Draw a picture?", kk: "Сурет салайын ба?" })
            : tx({ ru: "Записать на Диск?", en: "Save to Disk?", kk: "Дискіге жазайын ба?" })}</p>
          <ul className="tk-lines">{question.lines.map((line, index) => <li key={index}>{readable(line, lang)}</li>)}</ul>
        </div>
      </div>
      <div className="tk-actions">
        <button type="button" className="press tk-primary" disabled={busy} onClick={() => onAnswer({ questionId: question.id, choice: "yes" })}>{tx({ ru: "Разрешить", en: "Allow", kk: "Рұқсат беру" })}</button>
        <button type="button" className="press tk-quiet" disabled={busy} onClick={() => onAnswer({ questionId: question.id, choice: "no" })}>{tx({ ru: "Не надо", en: "No", kk: "Керек емес" })}</button>
      </div>
    </div>
  );
  return (
    <form className="tk-form" onSubmit={(event) => { event.preventDefault(); if (text.trim() && !busy) onAnswer({ questionId: question.id, text: text.trim() }); }}>
      <p className="tk-form-title">{question.title}</p>
      {question.options.length ? <div className="tk-options">{question.options.map((option) => <button key={option} type="button" className="press tk-option" disabled={busy} onClick={() => onAnswer({ questionId: question.id, choice: option })}>{option}</button>)}</div> : null}
      <div className="tk-own">
        <input className="field" maxLength={1000} value={text} onChange={(event) => setText(event.target.value)} aria-label={tx({ ru: "Свой ответ", en: "Your own answer", kk: "Өз жауабың" })} placeholder={tx({ ru: "Свой ответ", en: "Your own answer", kk: "Өз жауабың" })} />
        <button type="submit" className="press tk-primary" disabled={busy || !text.trim()}>{tx({ ru: "Ответить", en: "Answer", kk: "Жауап беру" })}</button>
      </div>
    </form>
  );
}

/** A long job in the chat: the plan, every step, forms for the person and the ways out. */
export function TaskCard({ id, onDone, onAsk, bare }: { id: string; onDone?: (task: TaskView) => void; onAsk?: (text: string) => void; /** The chat still shows no result of its own. */ bare: boolean }) {
  const tx = useTx();
  const { task, missing, busy, stop, resume, answer } = useAgentTask(id);
  const deliver = useRef(onDone);
  deliver.current = onDone;
  const finished = task?.status === "done" ? task.rev : -1;
  // `bare` is asked again after a late load of the history, so the result cannot stay outside the chat.
  useEffect(() => {
    if (finished < 0 || !task) return;
    deliver.current?.(task);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- once per finished revision
  }, [finished, bare]);
  useEffect(() => { if (finished >= 0) announceTasks(); }, [finished]);
  if (missing) return bare ? <p className="tk-gone">{tx({ ru: "Ход этого задания больше не хранится.", en: "The record of this job is no longer kept.", kk: "Бұл тапсырманың барысы енді сақталмайды." })}</p> : null;
  if (!task) return <div className="tk-card tk-loading" role="status" aria-label={tx({ ru: "Загружаю задание", en: "Loading the job", kk: "Тапсырма жүктелуде" })} />;
  return <TaskBody task={task} busy={busy} stop={stop} resume={resume} answer={answer} onAsk={onAsk} />;
}

type Hands = { busy: boolean; stop: () => Promise<string>; resume: () => Promise<string>; answer: (value: TaskAnswer) => Promise<string>; onAsk?: (text: string) => void };
const NO_HANDS: Hands = { busy: false, stop: async () => "", resume: async () => "", answer: async () => "" };
/** The record of a finished job in a published copy: everything is seen, nothing can be pressed. */
export const TaskRecord = ({ task }: { task: TaskView }) => <TaskBody task={task} {...NO_HANDS} record />;

function TaskBody({ task, busy, stop, resume, answer, onAsk, record = false }: Hands & { task: TaskView; record?: boolean }) {
  const tx = useTx();
  const [open, setOpen] = useState<boolean | null>(record ? true : null);
  const [look, setLook] = useState<TaskView["files"][number] | null>(null);
  const live = task.status === "running" || task.status === "queued";
  const rail = railOf(task.steps, tx);
  const top = rail.filter((step) => step.tool !== "think");
  const now = [...task.steps].reverse().find((step) => step.status === "running");
  const shown = open ?? (live || task.status === "waiting");
  const done = task.plan.filter((item) => item.status === "done").length;
  const run = async (work: Promise<string>) => { const error = await work; if (error) toast.error(error === "network" ? tx({ ru: "Нет связи. Попробуй ещё раз.", en: "No connection. Try again.", kk: "Байланыс жоқ. Қайталап көр." }) : error); };
  const status = task.status === "queued" ? tx({ ru: "В очереди", en: "Queued", kk: "Кезекте" })
    : task.status === "running" ? (now ? [stepTitle(now.tool, tx), now.detail].filter(Boolean).join(": ") : tx({ ru: "Работает", en: "Working", kk: "Жұмыс істеуде" }))
    : task.status === "waiting" ? tx({ ru: "Ждёт твоего ответа", en: "Waiting for your answer", kk: "Жауабыңды күтуде" })
    : task.status === "done" ? (task.canResume ? tx({ ru: "Готово частично", en: "Partly done", kk: "Жартылай дайын" }) : tx({ ru: "Готово", en: "Done", kk: "Дайын" }))
    : task.status === "stopped" ? tx({ ru: "Остановлено", en: "Stopped", kk: "Тоқтатылды" }) : tx({ ru: "Не закончено", en: "Not finished", kk: "Аяқталмады" });
  const files = task.files.filter((file) => file.url);
  const folders = task.files.filter((file) => file.folder);

  return (
    <section className="tk-card" data-state={task.status} aria-label={task.title}>
      <header className="tk-head">
        <Ring done={done} total={task.plan.length} state={task.status} />
        <button type="button" className="tk-heading" aria-expanded={shown} onClick={() => setOpen(!shown)}>
          <span className="tk-title">{task.title}</span>
          <span className="tk-status">{live ? <><Clock from={task.createdAt} tx={tx} /> · </> : null}<span role="status">{status}</span>{!live && task.finishedAt ? <> · <span className="tabular-nums">{spent(task.finishedAt - task.createdAt, tx)}</span></> : null}</span>
        </button>
        <span className="tk-meta">
          {live || task.status === "waiting"
            ? <button type="button" className="press tk-stop" disabled={busy} aria-label={tx({ ru: "Остановить задание", en: "Stop the job", kk: "Тапсырманы тоқтату" })} onClick={() => void run(stop())}><Square className="fill-current" aria-hidden="true" /></button>
            : <button type="button" className="press tk-stop" aria-label={shown ? tx({ ru: "Свернуть шаги", en: "Hide steps", kk: "Қадамдарды жасыру" }) : tx({ ru: "Показать шаги", en: "Show steps", kk: "Қадамдарды көрсету" })} onClick={() => setOpen(!shown)}><ChevronDown aria-hidden="true" data-open={shown || undefined} /></button>}
        </span>
      </header>

      {task.question ? <QuestionForm key={task.question.id} question={task.question} busy={busy} onAnswer={(value) => void run(answer(value))} /> : null}

      {shown && task.plan.length ? (
        <ol className="tk-plan" aria-label={tx({ ru: "План", en: "Plan", kk: "Жоспар" })}>
          {task.plan.map((item, index) => <li key={index} data-state={item.status}><span className="tk-tick" aria-hidden="true">{item.status === "done" ? <Check /> : null}</span><span>{item.title}</span></li>)}
        </ol>
      ) : null}
      {shown && top.length ? <StepRail steps={task.status === "running" ? rail : top} /> : null}
      {live && !top.length ? <p className="tk-hint">{tx({ ru: "Можно закрыть приложение: работа продолжится, а результат придёт уведомлением.", en: "You can close the app: the work goes on and the result arrives as a notification.", kk: "Қолданбаны жабуға болады: жұмыс жалғасады, нәтиже хабарландырумен келеді." })}</p> : null}

      {task.status === "failed" ? <p className="tk-error">{reason(task.error, tx)}</p> : null}
      {task.canResume ? <div className="tk-actions tk-foot"><button type="button" className="press tk-primary" disabled={busy} onClick={() => void run(resume())}><Play aria-hidden="true" className="fill-current" />{tx({ ru: "Продолжить", en: "Continue", kk: "Жалғастыру" })}</button></div> : null}
      {files.length || folders.length ? (
        <ul className="tk-files">
          {folders.map((file) => <li key={file.id}><span className="tk-file"><Folder aria-hidden="true" /><span>{file.name}</span></span></li>)}
          {files.map((file) => <li key={file.id}><a className="press tk-file" href={file.url} target="_blank" rel="noopener" onClick={(event) => {
            if (!record || event.metaKey || event.ctrlKey || event.shiftKey) return;
            event.preventDefault(); setLook(file);
          }}><FileText aria-hidden="true" /><span>{file.name}</span></a></li>)}
        </ul>
      ) : null}
      {look?.url ? <Suspense fallback={null}><FilePreview file={{ src: look.url, download: `${look.url}${look.url.includes("?") ? "&" : "?"}dl=1` }} label={look.name} onClose={() => setLook(null)} /></Suspense> : null}
      {task.next.length && onAsk ? (
        <div className="tk-next"><p>{tx({ ru: "Что дальше", en: "What next", kk: "Әрі қарай" })}</p>
          {task.next.map((item) => <button key={item} type="button" className="press" onClick={() => onAsk(item)}><span>{item}</span><ArrowUpRight aria-hidden="true" /></button>)}
        </div>
      ) : null}
    </section>
  );
}


