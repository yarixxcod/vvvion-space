import type { TaskStep, TaskView } from "../ai/tasks/types.ts";
import { escapeHtml } from "./telegram-format.ts";

const STEP: Record<string, [string, string]> = {
  think: ["💭", "Обдумывает"], web_search: ["🔎", "Поиск"], fetch_url: ["🌐", "Страница"], run_helpers: ["👥", "Помощники"], helper: ["👤", "Помощник"],
  calculate: ["🧮", "Расчёт"], generate_image: ["🎨", "Рисунок"], my_files: ["📂", "Диск"], my_folders: ["📂", "Диск"], read_my_file: ["📄", "Читает файл"],
  save_files: ["💾", "Сохраняет проект"], save_my_text: ["💾", "Сохраняет файл"], write_my_file: ["💾", "Сохраняет файл"], create_my_folder: ["📁", "Папка"], make_documents: ["📑", "Собирает документы"],
  calendar_create: ["📅", "Событие"], calendar_list: ["📅", "Календарь"], calendar_search: ["📅", "Календарь"], calendar_free: ["📅", "Календарь"],
  alarm_set: ["⏰", "Будильник"], alarm_list: ["⏰", "Будильники"], alarm_off: ["⏰", "Выключает будильник"],
  calendar_update: ["📅", "Меняет событие"], calendar_delete: ["📅", "Удаляет событие"], message_friend: ["✉️", "Сообщение другу"], weather: ["🌤", "Погода"], exchange_rates: ["💱", "Курс"], search_vvvion: ["🔎", "Поиск в VVVion"],
  edit_my_file: ["💾", "Правит файл"], memory_save: ["🧠", "Запоминает"], memory_forget: ["🧠", "Забывает"], send_web_image: ["🖼", "Картинка"],
  ask_user: ["❓", "Вопрос"], switch_model: ["🔀", "Модель занята, продолжает другая"], wait_provider: ["⏳", "Ждёт очереди у провайдера"], review: ["✔️", "Проверяет результат"], write_answer: ["✍️", "Пишет итог"],
};
const FAIL: Record<string, string> = {
  busy: "Провайдеры просят подождать: слишком много запросов.",
  provider: "Модель несколько раз не ответила.", empty: "Модель вернула пустой ответ.", context: "Задание не помещается в память этой модели. Разделите его или выберите другую в /models.",
  denied: "Провайдер модели отказался выполнять этот запрос.", model: "Эта модель больше недоступна. Выберите другую в /models.", time: "Работа шла дольше 25 минут и приостановлена.", crashed: "Работа прервалась из-за сбоя.",
};
const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

export function stepLine(step: Pick<TaskStep, "tool" | "detail" | "status" | "note">): string {
  const [icon, word] = STEP[step.tool] ?? ["🔌", "Сервис"];
  const bad = step.status === "error" ? " — не вышло" : "";
  return `${icon} ${word}${step.detail ? `: ${escapeHtml(cut(step.detail, 70))}` : ""}${bad}`;
}

const spent = (ms: number) => { const s = Math.max(0, Math.round(ms / 1000)); return s < 60 ? `${s} с` : `${Math.floor(s / 60)} мин${s % 60 && s < 600 ? ` ${s % 60} с` : ""}`; };

/** The one message that changes while a job runs. */
export function taskProgressHtml(task: Pick<TaskView, "title" | "status" | "plan" | "steps" | "createdAt" | "finishedAt" | "canResume" | "error">, now = Date.now()): string {
  const done = task.plan.filter((item) => item.status === "done").length;
  const time = spent((task.finishedAt ?? now) - task.createdAt);
  const state = task.status === "queued" ? "В очереди" : task.status === "running" ? "Работаю" : task.status === "waiting" ? "Жду вашего ответа" : task.status === "done" ? (task.canResume ? "Готово частично" : "Готово") : task.status === "stopped" ? "Остановлено" : "Не закончено";
  const live = task.status === "queued" || task.status === "running" || task.status === "waiting";
  const plan = task.plan.map((item) => `${item.status === "done" ? "✅" : item.status === "doing" && live ? "▶️" : "▫️"} ${escapeHtml(cut(item.title, 100))}`);
  const top = task.steps.filter((step) => step.tool !== "think");
  const steps = live ? top.slice(-4).map(stepLine) : [];
  return [
    `<b>${escapeHtml(cut(task.title, 120))}</b>`,
    `${state}${task.plan.length ? ` · ${done}/${task.plan.length}` : ""} · ${time}${!live && top.length ? ` · шагов: ${top.length}` : ""}`,
    plan.length ? `\n${plan.join("\n")}` : "",
    steps.length ? `\n${steps.join("\n")}` : "",
    task.status === "failed" ? `\n${FAIL[task.error] ?? "Задание остановилось."} Сделанное сохранено.` : "",
    live && !top.length ? "\nМожно закрыть чат: результат придёт сюда." : "",
  ].filter(Boolean).join("\n");
}
