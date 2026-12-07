import { Activity, ChevronDown } from "lucide-react";
import { FriendlyErrorText } from "@/components/yaronetic/section-unavailable";
import { useEffect, useRef, useState } from "react";
import { isNetworkError } from "@/lib/load-error";
import { useLang } from "@/lib/lang";
import { uiLocale } from "@/lib/ui-format";
import { getServiceStatus } from "@/lib/social/service-status";
import { RELEASE } from "@/lib/release";

const labels = {
  ru: { title: "Состояние сервиса", hide: "Свернуть", check: "Проверить", retry: "Проверить снова", busy: "Проверяем…", app: "Версия приложения", network: "Сеть устройства", online: "Подключена", offline: "Нет сети", server: "Версия сервера", db: "База данных", ok: "Отвечает", bad: "Не ответила", models: "Каталог моделей", skipped: "Не проверен", disk: "Метаданные диска", diskOn: "Доступны", diskOff: "Недоступны", mega: "Мегадиск", megaOk: "Настроен", megaBad: "Узел не готов", megaOff: "Не подключён", newer: "Доступна другая версия. Сохраните черновики перед обновлением страницы.", note: "Проверка не отправляет запрос ИИ и не списывает вубли. Передача файлов не проверяется.", checked: "Проверено:", timeout: "Сервер не ответил за 10 секунд", auth: "Войдите в аккаунт для проверки сервиса", error: "Не удалось проверить сервис" },
  en: { title: "Service status", hide: "Collapse", check: "Check", retry: "Check again", busy: "Checking…", app: "App version", network: "Device connection", online: "Online", offline: "Offline", server: "Server version", db: "Database", ok: "Responding", bad: "Not responding", models: "Model catalog", skipped: "Not checked", disk: "Disk metadata", diskOn: "Available", diskOff: "Unavailable", mega: "Mega Disk", megaOk: "Configured", megaBad: "Node not ready", megaOff: "Not connected", newer: "A different version is available. Save your drafts before refreshing.", note: "This check doesn’t send an AI request or spend Vubli. File transfers are not checked.", checked: "Checked:", timeout: "The server did not respond within 10 seconds", auth: "Sign in to check service status", error: "Could not check service status" },
  kk: { title: "Сервис күйі", hide: "Жию", check: "Тексеру", retry: "Қайта тексеру", busy: "Тексерілуде…", app: "Қолданба нұсқасы", network: "Құрылғы желісі", online: "Қосылған", offline: "Желі жоқ", server: "Сервер нұсқасы", db: "Дерекқор", ok: "Жауап береді", bad: "Жауап бермеді", models: "Үлгілер каталогы", skipped: "Тексерілмеді", disk: "Диск метадеректері", diskOn: "Қолжетімді", diskOff: "Қолжетімсіз", mega: "Мегадиск", megaOk: "Бапталған", megaBad: "Түйін дайын емес", megaOff: "Қосылмаған", newer: "Басқа нұсқа қолжетімді. Бетті жаңартпас бұрын нобайларды сақтаңыз.", note: "Тексеру ЖИ сұрауын жібермейді және Вубли жұмсамайды. Файл тасымалы тексерілмейді.", checked: "Тексерілген уақыт:", timeout: "Сервер 10 секундта жауап бермеді", auth: "Сервис күйін тексеру үшін кіріңіз", error: "Сервис күйін тексеру мүмкін болмады" },
} as const;

export function ServiceStatus({ compact = false }: { compact?: boolean }) {
  const lang = useLang();
  const s = labels[lang];
  const [open, setOpen] = useState(false);
  const [online, setOnline] = useState(true);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Awaited<ReturnType<typeof getServiceStatus>> | null>(null);
  const [error, setError] = useState<"timeout" | "auth" | "error" | "network" | null>(null);
  const sequence = useRef(0);
  useEffect(() => {
    const change = () => setOnline(navigator.onLine);
    change();
    window.addEventListener("online", change);
    window.addEventListener("offline", change);
    return () => {
      sequence.current++;
      window.removeEventListener("online", change);
      window.removeEventListener("offline", change);
    };
  }, []);
  async function refresh() {
    const run = ++sequence.current;
    setBusy(true);
    setError(null);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Error("local status timeout");
    try {
      const row = await Promise.race([
        getServiceStatus(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(timeout), 10000);
        }),
      ]);
      if (sequence.current === run) setResult(row);
    } catch (err) {
      if (sequence.current === run) {
        setResult(null);
        setError(err === timeout ? "timeout" : err instanceof Error && /Unauthorized/i.test(err.message) ? "auth"
          : isNetworkError(err) ? "network" : "error");
      }
    } finally {
      clearTimeout(timer);
      if (sequence.current === run) setBusy(false);
    }
  }
  return (
    <section className={compact ? "vv-account-settings-group overflow-hidden" : "mt-3 rounded-xl border border-line"}>
      <button type="button" aria-expanded={open} className="press flex min-h-12 w-full min-w-0 items-center gap-2.5 px-3 text-start text-sm font-medium hover:bg-subtle"
        onClick={() => { setOpen(!open); if (!open && !result && !busy) void refresh(); }}>
        <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-accent/10 text-accent"><Activity className="size-[18px]" aria-hidden="true" /></span>
        <span className="min-w-0 flex-1 break-words">{s.title}</span>
        <span className="text-xs text-muted">{open ? s.hide : s.check}</span>
        <ChevronDown className={open ? "size-4 shrink-0 rotate-180 text-muted" : "size-4 shrink-0 text-muted"} aria-hidden="true" />
      </button>
      {open ? (
        <div className="border-t border-line px-3 pb-3 pt-2 text-xs leading-relaxed">
          <dl className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-x-3 gap-y-2 break-words">
            <dt className="text-muted">{s.app}</dt><dd>{RELEASE}</dd>
            <dt className="text-muted">{s.network}</dt><dd>{online ? s.online : s.offline}</dd>
            {result ? <>
              <dt className="text-muted">{s.server}</dt><dd>{result.version}{result.commit ? ` · ${result.commit}` : ""}</dd>
              <dt className="text-muted">{s.db}</dt><dd>{result.database ? s.ok : s.bad}</dd>
              <dt className="text-muted">{s.models}</dt><dd>{result.models == null ? s.skipped : new Intl.NumberFormat(uiLocale(lang)).format(result.models)}</dd>
              <dt className="text-muted">{s.disk}</dt><dd>{result.disk ? s.diskOn : s.diskOff}</dd>
              <dt className="text-muted">{s.mega}</dt><dd>{result.mega?.active ? result.mega.status === "ready" ? s.megaOk : s.megaBad : s.megaOff}</dd>
            </> : null}
          </dl>
          {result?.version !== undefined && result.version !== RELEASE ? <p role="status" className="mt-3 text-accent">{s.newer}</p> : null}
          {error ? <p role="alert" className="mt-3 text-danger">{error === "network" ? <FriendlyErrorText error="Failed to fetch" /> : s[error]}</p> : null}
          <p className="mt-3 text-muted">{s.note}</p>
          {result ? <time className="mt-2 block text-muted" dateTime={result.checkedAt}>{s.checked} {new Date(result.checkedAt).toLocaleTimeString(uiLocale(lang))}</time> : null}
          <button type="button" disabled={busy} className="press mt-2 min-h-11 rounded-xl border border-line px-3 disabled:opacity-40" onClick={() => void refresh()}>{busy ? s.busy : s.retry}</button>
        </div>
      ) : null}
    </section>
  );
}
