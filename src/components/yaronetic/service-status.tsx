import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Activity, Bell, Check, ChevronDown, CircleAlert, CircleCheck, CircleMinus, Clock, Cloud, CreditCard, Database, HardDrive, RefreshCw, Shield, Sparkles, TriangleAlert, Wifi, X } from "lucide-react";
import { FriendlyErrorText } from "@/components/yaronetic/section-unavailable";
import { sizeLabel } from "@/components/yaronetic/upload-meter";
import { isNetworkError } from "@/lib/load-error";
import { useLang, useTx } from "@/lib/lang";
import { RELEASE } from "@/lib/release";
import { getServiceStatus } from "@/lib/social/service-status";
import { overall, type Health, type StatusReport } from "@/lib/social/status-core";
import { uiLocale } from "@/lib/ui-format";
import { Spinner } from "./spinner";
import "./service-status.css";

const EVERY_MS = 30_000;

function State({ state, label }: { state: Health; label: string }) {
  const Icon = state === "ok" ? CircleCheck : state === "slow" ? TriangleAlert : state === "down" ? CircleAlert : CircleMinus;
  return <span className="ss-state" data-state={state}><Icon aria-hidden />{label}</span>;
}

function Row({ icon, title, note, state, label }: { icon: ReactNode; title: string; note: string; state: Health; label?: string }) {
  const tx = useTx();
  return <li className="ss-row">
    <span className="ss-icon" aria-hidden="true">{icon}</span>
    <span className="min-w-0 flex-1"><span className="block text-sm font-medium">{title}</span><span className="block text-xs text-muted">{note}</span></span>
    <State state={state} label={label ?? tx(state === "ok" ? { ru: "Работает", en: "Working", kk: "Істеп тұр" } : state === "slow" ? { ru: "С перебоями", en: "Unstable", kk: "Іркілістермен" } : state === "down" ? { ru: "Не отвечает", en: "Down", kk: "Жауап жоқ" } : { ru: "Не подключено", en: "Not set up", kk: "Қосылмаған" })} />
  </li>;
}

export function ServiceStatus({ compact = false }: { compact?: boolean }) {
  const tx = useTx();
  const lang = useLang();
  const locale = uiLocale(lang);
  const [open, setOpen] = useState(false);
  const [online, setOnline] = useState(true);
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<StatusReport | null>(null);
  const [ping, setPing] = useState<number | null>(null);
  const [error, setError] = useState<"timeout" | "auth" | "network" | "error" | null>(null);
  const run = useRef(0);

  const refresh = useCallback(async () => {
    const mine = ++run.current;
    setBusy(true);
    const started = performance.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Error("status timeout");
    try {
      const next = await Promise.race([getServiceStatus(), new Promise<never>((_, reject) => { timer = setTimeout(() => reject(late), 15_000); })]);
      if (run.current !== mine) return;
      setReport(next);
      setPing(Math.max(1, Math.round(performance.now() - started - next.tookMs)));
      setError(null);
    } catch (err) {
      if (run.current === mine) setError(err === late ? "timeout" : err instanceof Error && /Unauthorized/i.test(err.message) ? "auth" : isNetworkError(err) ? "network" : "error");
    } finally {
      clearTimeout(timer);
      if (run.current === mine) setBusy(false);
    }
  }, []);

  useEffect(() => {
    const change = () => setOnline(navigator.onLine);
    change();
    window.addEventListener("online", change);
    window.addEventListener("offline", change);
    return () => { window.removeEventListener("online", change); window.removeEventListener("offline", change); };
  }, []);
  useEffect(() => {
    if (!open) return;
    void refresh();
    const timer = setInterval(() => { if (!document.hidden) void refresh(); }, EVERY_MS);
    return () => { clearInterval(timer); run.current++; };
  }, [open, refresh]);

  const n = (value: number) => value.toLocaleString(locale);
  const verdict = !online || error ? "down" : report ? overall(report) : "wait";
  const title = tx({ ru: "Статус системы", en: "System status", kk: "Жүйе күйі" });
  const headline = !online ? tx({ ru: "Нет сети на устройстве", en: "This device is offline", kk: "Құрылғыда желі жоқ" })
    : error === "auth" ? tx({ ru: "Войдите в аккаунт", en: "Sign in first", kk: "Аккаунтқа кіріңіз" })
    : error ? tx({ ru: "Сервер не ответил", en: "The server did not answer", kk: "Сервер жауап бермеді" })
    : verdict === "ok" ? tx({ ru: "Всё работает", en: "Everything works", kk: "Бәрі істеп тұр" })
    : verdict === "partial" ? tx({ ru: "Есть перебои", en: "Some parts have trouble", kk: "Іркіліс бар" })
    : verdict === "down" ? tx({ ru: "Сбой сервиса", en: "Service outage", kk: "Сервис істен шықты" })
    : tx({ ru: "Проверяем…", en: "Checking…", kk: "Тексерілуде…" });
  const asked = report?.ai.hours.reduce((sum, hour) => sum + hour.requests, 0) ?? 0;
  const good = report?.ai.hours.reduce((sum, hour) => sum + hour.accepted, 0) ?? 0;
  const hour = (at: number) => new Date(at).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });

  return (
    <section className={compact ? "vv-account-settings-group overflow-hidden" : "mt-3 rounded-xl border border-line"}>
      <button type="button" aria-expanded={open} className="press flex min-h-12 w-full min-w-0 items-center gap-2.5 px-3 text-start text-sm font-medium hover:bg-subtle" onClick={() => setOpen(!open)}>
        <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-accent/10 text-accent"><Activity className="size-[18px]" aria-hidden="true" /></span>
        <span className="min-w-0 flex-1 break-words">{title}</span>
        <ChevronDown className={open ? "size-4 shrink-0 rotate-180 text-muted" : "size-4 shrink-0 text-muted"} aria-hidden="true" />
      </button>
      {open ? (
        <div className="border-t border-line p-3">
          <div className="ss-hero">
            <span className="ss-orb" data-state={verdict} aria-hidden="true">{verdict === "wait" ? <Spinner /> : verdict === "ok" ? <Check /> : verdict === "partial" ? <TriangleAlert /> : <X />}</span>
            <div className="min-w-0 flex-1">
              <p className="font-serif text-xl leading-tight tracking-tight" role="status">{headline}</p>
              {report ? <p className="text-xs text-muted">{tx({ ru: "Проверено в", en: "Checked at", kk: "Тексерілді" })} {new Date(report.checkedAt).toLocaleTimeString(locale)}</p> : null}
            </div>
            <button type="button" disabled={busy} className="press grid size-11 shrink-0 place-items-center rounded-xl border border-line disabled:opacity-60" aria-label={tx({ ru: "Проверить снова", en: "Check again", kk: "Қайта тексеру" })} onClick={() => void refresh()}>{busy ? <Spinner /> : <RefreshCw className="size-4" aria-hidden />}</button>
          </div>
          {error === "network" ? <p className="mt-2 text-sm text-danger"><FriendlyErrorText error="Failed to fetch" /></p> : null}
          {report ? <>
            <div className="mt-4 rounded-2xl bg-bg p-3">
              <div className="flex items-baseline justify-between gap-2 text-sm">
                <span className="flex items-center gap-1.5 font-medium"><Sparkles className="size-4 text-accent" aria-hidden />{tx({ ru: "Ответы моделей за сутки", en: "Model replies, 24 hours", kk: "Тәуліктегі модель жауаптары" })}</span>
                <span className="font-semibold tabular-nums">{asked ? `${n(Math.round((good / asked) * 1000) / 10)}%` : "—"}</span>
              </div>
              <div className="ss-bars" role="img" aria-label={tx({ ru: `Успешных запросов ${good} из ${asked}`, en: `${good} of ${asked} requests succeeded`, kk: `${asked} сұраудың ${good} сәтті` })}>
                {report.ai.hours.map((item) => <i key={item.at} title={`${hour(item.at)} · ${item.accepted}/${item.requests}`} data-state={!item.requests ? undefined : item.accepted / item.requests >= 0.9 ? "ok" : item.accepted ? "slow" : "down"} />)}
              </div>
              <p className="mt-1.5 flex justify-between text-[0.6875rem] text-muted"><span>{hour(report.ai.hours[0]!.at)}</span><span>{tx({ ru: "сейчас", en: "now", kk: "қазір" })}</span></p>
              <p className="mt-1.5 text-xs text-muted">{asked ? tx({ ru: `Запросов: ${n(asked)}. Если один провайдер отказал, VVVion сразу спрашивает другого.`, en: `Requests: ${n(asked)}. If one provider fails, VVVion asks another right away.`, kk: `Сұрау: ${n(asked)}. Бір провайдер бас тартса, VVVion бірден басқасынан сұрайды.` }) : tx({ ru: "За сутки запросов не было.", en: "No requests in the last day.", kk: "Тәулікте сұрау болмады." })}</p>
            </div>
            <ul className="mt-3 [&>li:first-child]:border-t-0">
              <Row icon={<Wifi />} title={tx({ ru: "Связь с сервером", en: "Connection", kk: "Сервермен байланыс" })} note={ping ? `${n(ping)} ${tx({ ru: "мс от вас до сервера", en: "ms from you to the server", kk: "мс сізден серверге" })}` : ""} state={!ping || ping < 900 ? "ok" : "slow"} label={ping && ping >= 900 ? tx({ ru: "Медленно", en: "Slow", kk: "Баяу" }) : undefined} />
              <Row icon={<Sparkles />} title={tx({ ru: "Модели ИИ", en: "AI models", kk: "ЖИ модельдері" })} note={`${tx({ ru: "Доступно", en: "Available", kk: "Қолжетімді" })}: ${n(report.ai.models)}${report.ai.averageMs ? ` · ${tx({ ru: "отклик", en: "response", kk: "жауап" })} ${(report.ai.averageMs / 1000).toLocaleString(locale, { maximumFractionDigits: 1 })} ${tx({ ru: "с", en: "s", kk: "с" })}` : ""}`} state={report.ai.state} />
              <Row icon={<Database />} title={tx({ ru: "База данных", en: "Database", kk: "Дерекқор" })} note={report.database.ms ? `${tx({ ru: "Ответ за", en: "Answered in", kk: "Жауап" })} ${n(report.database.ms)} ${tx({ ru: "мс", en: "ms", kk: "мс" })}` : tx({ ru: "Нет ответа", en: "No answer", kk: "Жауап жоқ" })} state={report.database.state} />
              <Row icon={<HardDrive />} title={tx({ ru: "Диск", en: "Disk", kk: "Диск" })} note={`${tx({ ru: "Ваших файлов", en: "Your files", kk: "Файлдарыңыз" })}: ${n(report.disk.files)} · ${sizeLabel(report.disk.bytes, lang)}`} state={report.disk.state} />
              {report.mega.total ? <Row icon={<Cloud />} title={tx({ ru: "Мегадиск", en: "Megadisk", kk: "Мегадиск" })} note={`${tx({ ru: "Готовых серверов", en: "Servers ready", kk: "Дайын серверлер" })}: ${report.mega.ready} / ${report.mega.total}${report.mega.mine === "waiting" ? ` · ${tx({ ru: "ваш готовится", en: "yours is being prepared", kk: "сіздікі дайындалуда" })}` : ""}`} state={report.mega.state} /> : null}
              {report.vpn.total ? <Row icon={<Shield />} title="VPN" note={`${tx({ ru: "Серверов на связи", en: "Servers online", kk: "Байланыстағы серверлер" })}: ${report.vpn.up} / ${report.vpn.total}`} state={report.vpn.state} /> : null}
              {report.payments.state !== "off" ? <Row icon={<CreditCard />} title={tx({ ru: "Пополнение вублей", en: "Vubli top-ups", kk: "Вубль толықтыру" })} note="CryptoBot" state={report.payments.state} /> : null}
              {report.push.state !== "off" ? <Row icon={<Bell />} title={tx({ ru: "Уведомления в браузере", en: "Browser notifications", kk: "Браузер хабарландырулары" })} note={tx({ ru: "Отправка настроена", en: "Sending is set up", kk: "Жіберу бапталған" })} state="ok" label={tx({ ru: "Включены", en: "On", kk: "Қосулы" })} /> : null}
              {report.jobs.state !== "off" ? <Row icon={<Clock />} title={tx({ ru: "Задачи по расписанию", en: "Scheduled tasks", kk: "Кесте бойынша тапсырмалар" })} note={report.jobs.at ? `${tx({ ru: "Последний запуск в", en: "Last run at", kk: "Соңғы іске қосу" })} ${new Date(report.jobs.at).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })}` : tx({ ru: "Ещё не запускались", en: "Not run yet", kk: "Әлі іске қосылмаған" })} state={report.jobs.state} /> : null}
            </ul>
            <p className="mt-2 border-t border-line pt-3 text-xs text-muted">{tx({ ru: "Версия", en: "Version", kk: "Нұсқа" })} {report.version}{report.commit ? ` · ${report.commit}` : ""} · {tx({ ru: "сервер запущен", en: "server started", kk: "сервер қосылған" })} {new Date(report.upSince).toLocaleString(locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</p>
            {report.version !== RELEASE ? <p role="status" className="mt-2 text-sm text-accent">{tx({ ru: "Вышла новая версия. Сохраните черновики и обновите страницу.", en: "A new version is out. Save your drafts and reload.", kk: "Жаңа нұсқа шықты. Нобайларды сақтап, бетті жаңартыңыз." })}</p> : null}
          </> : null}
        </div>
      ) : null}
    </section>
  );
}
