import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Briefcase, ChevronLeft, Copy, Gamepad2, Gauge, Phone, Play, Radio, RotateCw, Square, Trash2, Tv, Video } from "lucide-react";
import { toast } from "sonner";
import { FriendlyErrorText } from "@/components/yaronetic/section-unavailable";
import { goodFor, measureSpeed, type SpeedMode, type SpeedPhase, type SpeedResult, type SpeedUse } from "@/lib/speed/measure";
import { useTx } from "@/lib/lang";

const empty: SpeedResult = { download: null, upload: null, ping: null, jitter: null, loaded: null, spent: 0, edge: null };
type Past = { at: number; mode: SpeedMode } & Pick<SpeedResult, "download" | "upload" | "ping" | "jitter" | "loaded">;
const KEY = "vvvion.speed";
function readPast(): Past[] {
  try { const rows = JSON.parse(localStorage.getItem(KEY) ?? "[]") as Past[]; return Array.isArray(rows) ? rows.filter((row) => Number.isFinite(row?.at)).slice(0, 20) : []; } catch { return []; }
}
function savePast(rows: Past[]) { try { localStorage.setItem(KEY, JSON.stringify(rows)); } catch { /* The list lasts until the page closes. */ } }
/** The dial grows as the logarithm: 1, 10, 100 and 1000 Mbps stand at equal steps. */
const onDial = (value: number) => Math.min(1, Math.log10(Math.max(0, value) + 1) / 3);
const ARC = 415;

export function SpeedTest({ onBack }: { onBack: () => void }) {
  const tx = useTx();
  const locale = tx({ ru: "ru-RU", en: "en-GB", kk: "kk-KZ" });
  const show = (n: number | null, digits = 1) => (n === null ? "–" : n.toLocaleString(locale, { maximumFractionDigits: n >= 100 ? 0 : digits }));
  const [mode, setMode] = useState<SpeedMode>("light");
  const [result, setResult] = useState<SpeedResult>(empty);
  const [live, setLive] = useState<number | null>(null);
  const [line, setLine] = useState<{ phase: SpeedPhase; value: number }[]>([]);
  const [phase, setPhase] = useState<SpeedPhase | "done" | null>(null);
  const [past, setPast] = useState<Past[]>([]);
  const [error, setError] = useState("");
  const abort = useRef<AbortController | null>(null);
  const busy = phase === "ping" || phase === "download" || phase === "upload";
  useEffect(() => { setPast(readPast()); return () => abort.current?.abort(); }, []);

  async function start() {
    if (abort.current) return;
    const controller = new AbortController();
    abort.current = controller;
    setError(""); setResult(empty); setLine([]); setLive(null); setPhase("ping");
    try {
      const next = await measureSpeed(AbortSignal.any([controller.signal, AbortSignal.timeout(60_000)]), (step, now, speed) => {
        setPhase(step); setResult(now); setLive(speed);
        if (speed !== null) setLine((all) => [...all, { phase: step, value: speed }]);
      }, mode);
      if (controller.signal.aborted) return;
      setResult(next); setLive(null); setPhase("done");
      const rows = [{ at: Date.now(), mode, download: next.download, upload: next.upload, ping: next.ping, jitter: next.jitter, loaded: next.loaded }, ...readPast()].slice(0, 20);
      savePast(rows); setPast(rows);
    } catch {
      if (!controller.signal.aborted) {
        setError(tx({ ru: "Не удалось завершить тест. Проверьте соединение и попробуйте снова.", en: "The test could not finish. Check your connection and try again.", kk: "Тест аяқталмады. Байланысты тексеріп, қайталаңыз." }));
        setPhase(null);
      }
    } finally { if (abort.current === controller) abort.current = null; }
  }
  const stop = () => { abort.current?.abort(); abort.current = null; setLive(null); setPhase(null); };
  const mbit = tx({ ru: "Мбит/с", en: "Mbps", kk: "Мбит/с" }), ms = tx({ ru: "мс", en: "ms", kk: "мс" });
  const label = phase === "ping" ? tx({ ru: "Проверяем задержку", en: "Measuring latency", kk: "Кідірісті өлшеу" })
    : phase === "download" ? tx({ ru: "Шаг 1 из 2: измеряем скачивание", en: "Measuring download", kk: "Жүктеуді өлшеу" })
      : phase === "upload" ? tx({ ru: "Шаг 2 из 2: измеряем отправку", en: "Measuring upload", kk: "Жіберуді өлшеу" })
        : phase === "done" ? tx({ ru: "Готово", en: "Done", kk: "Дайын" }) : tx({ ru: "Проверьте своё соединение", en: "Check your connection", kk: "Байланысты тексеріңіз" });
  const current = phase === "ping" ? result.ping : phase === "done" ? result.download : live ?? result.download;
  const facts = [
    { icon: Radio, title: tx({ ru: "Задержка", en: "Latency", kk: "Кідіріс" }), value: result.ping, unit: ms },
    { icon: Gauge, title: tx({ ru: "Под нагрузкой", en: "Under load", kk: "Жүктеме кезінде" }), value: result.loaded, unit: ms },
  ];
  const ways = [
    { id: "download", icon: ArrowDown, title: tx({ ru: "Скачивание", en: "Download", kk: "Жүктеу" }), value: phase === "download" ? live : result.download, color: "var(--accent)" },
    { id: "upload", icon: ArrowUp, title: tx({ ru: "Отправка", en: "Upload", kk: "Жіберу" }), value: phase === "upload" ? live : result.upload, color: "var(--ok)" },
  ];
  const uses: { id: SpeedUse; icon: typeof Tv; name: string }[] = [
    { id: "hd", icon: Video, name: tx({ ru: "Видео HD", en: "HD video", kk: "HD бейне" }) },
    { id: "uhd", icon: Tv, name: tx({ ru: "Видео 4K", en: "4K video", kk: "4K бейне" }) },
    { id: "calls", icon: Phone, name: tx({ ru: "Видеозвонки", en: "Video calls", kk: "Бейнеқоңыраулар" }) },
    { id: "games", icon: Gamepad2, name: tx({ ru: "Онлайн-игры", en: "Online games", kk: "Онлайн ойындар" }) },
    { id: "work", icon: Briefcase, name: tx({ ru: "Большие файлы", en: "Big files", kk: "Үлкен файлдар" }) },
  ];
  const grades = [tx({ ru: "Не хватит", en: "Not enough", kk: "Жетпейді" }), tx({ ru: "С перебоями", en: "With breaks", kk: "Үзіліспен" }), tx({ ru: "Отлично", en: "Great", kk: "Тамаша" })];
  const good = phase === "done" ? goodFor(result) : null;
  const top = Math.max(1, ...line.map((item) => item.value));
  async function copy() {
    const text = `${tx({ ru: "Скорость интернета", en: "Internet speed", kk: "Интернет жылдамдығы" })}: ↓ ${show(result.download)} ${mbit}, ↑ ${show(result.upload)} ${mbit}, ${show(result.ping, 0)} ${ms}. vvvion.space`;
    try { await navigator.clipboard.writeText(text); toast.success(tx({ ru: "Результат скопирован", en: "Copied", kk: "Көшірілді" })); } catch { toast.error(tx({ ru: "Не скопировалось", en: "Not copied", kk: "Көшірілмеді" })); }
  }
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 px-3 pt-3">
        <button type="button" onClick={onBack} className="press inline-flex h-11 items-center gap-1 rounded-xl px-2 text-sm text-muted"><ChevronLeft className="size-4" />{tx({ ru: "Сервисы", en: "Services", kk: "Сервистер" })}</button>
        <h3 className="text-xl font-semibold">{tx({ ru: "Скорость интернета", en: "Internet speed", kk: "Интернет жылдамдығы" })}</h3>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5">
        <div className="mx-auto grid max-w-4xl gap-4 lg:grid-cols-2">
          <section className="speed-panel rounded-3xl border border-line p-5 text-center">
            <div className="mx-auto inline-flex rounded-full bg-subtle p-1 text-sm" role="radiogroup" aria-label={tx({ ru: "Точность", en: "Accuracy", kk: "Дәлдік" })}>
              {([["light", tx({ ru: "Быстрый", en: "Quick", kk: "Жылдам" })], ["full", tx({ ru: "Точный", en: "Precise", kk: "Дәл" })]] as const).map(([id, name]) => (
                <button key={id} type="button" role="radio" aria-checked={mode === id} disabled={busy} onClick={() => setMode(id)} className={`press min-h-10 rounded-full px-4 ${mode === id ? "bg-elev font-medium text-fg" : "text-muted"}`}>{name}</button>
              ))}
            </div>
            <div className="relative mx-auto mt-4 size-60">
              <svg viewBox="0 0 220 220" className="absolute inset-0 size-full rotate-[135deg]" aria-hidden="true">
                <circle cx="110" cy="110" r="88" fill="none" stroke="var(--line)" strokeWidth="14" strokeLinecap="round" strokeDasharray={`${ARC} 999`} />
                <circle cx="110" cy="110" r="88" fill="none" stroke={phase === "upload" ? "var(--ok)" : "var(--accent)"} strokeWidth="14" strokeLinecap="round" strokeDasharray={`${phase === "ping" || current === null ? 0.1 : Math.max(0.1, ARC * onDial(current))} 999`} className="transition-[stroke-dasharray] duration-300 motion-reduce:transition-none" />
              </svg>
              <div className="absolute inset-0 grid place-content-center">
                <p className="text-5xl font-semibold tabular-nums">{show(current, phase === "ping" ? 0 : 1)}</p>
                <span className="mt-1 text-sm text-muted">{phase === "ping" ? ms : mbit}</span>
              </div>
            </div>
            <p className="text-sm" role="status" aria-live="polite">{label}</p>
            <dl className="mt-4 grid grid-cols-2 gap-2 text-left">{ways.map(({ id, icon: Mark, title, value, color }) => (
              <div key={id} className="rounded-2xl border p-3.5 transition-colors" style={{ borderColor: phase === id ? color : "var(--line)", background: "var(--elev)" }}>
                <dt className="flex items-center gap-1.5 text-sm text-muted"><Mark className="size-4" style={{ color }} />{title}</dt>
                <dd className="mt-1 text-3xl font-semibold tabular-nums">{show(value)}<span className="ml-1 text-sm font-normal text-muted">{mbit}</span></dd>
              </div>))}</dl>
            <div className="mt-3 h-16" aria-hidden="true">
              {line.length > 1 ? (
                <svg viewBox="0 0 300 60" preserveAspectRatio="none" className="size-full">
                  {(["download", "upload"] as const).map((kind) => {
                    const points = line.flatMap((item, at) => item.phase === kind ? [`${((at / Math.max(40, line.length - 1)) * 300).toFixed(1)},${(58 - (item.value / top) * 54).toFixed(1)}`] : []);
                    return points.length > 1 ? <polyline key={kind} points={points.join(" ")} fill="none" stroke={kind === "upload" ? "var(--ok)" : "var(--accent)"} strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" /> : null;
                  })}
                </svg>
              ) : null}
            </div>
            {error ? <p className="mt-2 text-sm text-danger" role="alert"><FriendlyErrorText error={error} /></p> : null}
            <button type="button" className="press mt-3 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-accent px-4 font-medium text-accent-fg" onClick={() => (busy ? stop() : void start())}>
              {busy ? <Square className="size-4" /> : phase === "done" ? <RotateCw className="size-4" /> : <Play className="size-4" />}
              {busy ? tx({ ru: "Остановить", en: "Stop", kk: "Тоқтату" }) : phase === "done" ? tx({ ru: "Проверить ещё раз", en: "Test again", kk: "Қайта тексеру" }) : tx({ ru: "Начать проверку", en: "Start test", kk: "Тексеруді бастау" })}
            </button>
            <p className="mt-3 text-xs leading-relaxed text-muted">{mode === "light" ? tx({ ru: "Тратит до 25 МБ трафика.", en: "Uses up to 25 MB of data.", kk: "25 МБ дейін трафик жұмсайды." }) : tx({ ru: "Точнее на быстрых линиях. Тратит до 370 МБ, лучше по Wi‑Fi.", en: "More precise on fast lines. Uses up to 370 MB, better on Wi‑Fi.", kk: "Жылдам желіде дәлірек. 370 МБ дейін жұмсайды, Wi‑Fi дұрыс." })}</p>
          </section>
          <div className="grid content-start gap-4">
            <dl className="grid grid-cols-2 gap-2">
              {facts.map(({ icon: Mark, title, value, unit }) => (
                <div key={title} className="rounded-2xl border border-line bg-elev p-3.5">
                  <dt className="flex items-center gap-1.5 text-sm text-muted"><Mark className="size-4" />{title}</dt>
                  <dd className="mt-1 text-2xl font-semibold tabular-nums">{show(value, unit === ms ? 0 : 1)} <span className="text-sm font-normal text-muted">{unit}</span></dd>
                </div>
              ))}
            </dl>
            {good ? (
              <section className="rounded-3xl border border-line bg-elev p-4">
                <div className="flex items-center justify-between gap-3"><h4 className="font-semibold">{tx({ ru: "На что хватит", en: "What it is good for", kk: "Неге жетеді" })}</h4><button type="button" onClick={() => void copy()} className="press inline-flex min-h-11 items-center gap-2 rounded-xl px-2 text-sm text-muted"><Copy className="size-4" />{tx({ ru: "Копировать", en: "Copy", kk: "Көшіру" })}</button></div>
                <ul className="mt-1">{uses.map(({ id, icon: Mark, name }) => (
                  <li key={id} className="flex min-h-11 items-center gap-3"><Mark className="size-4 text-muted" /><span className="flex-1">{name}</span><span className={`text-sm font-medium ${good[id] === 2 ? "text-ok" : good[id] === 1 ? "text-fg" : "text-danger"}`}>{grades[good[id]]}</span></li>
                ))}</ul>
                {result.edge ? <p className="mt-2 border-t border-line pt-3 text-sm text-muted">{tx({ ru: "Узел измерения", en: "Test server", kk: "Өлшеу торабы" })}: Cloudflare {[result.edge.place, result.edge.provider].filter(Boolean).join(", ")}</p> : null}
              </section>
            ) : null}
            {past.length ? (
              <section className="rounded-3xl border border-line bg-elev p-4">
                <div className="flex items-center justify-between gap-3"><h4 className="font-semibold">{tx({ ru: "Прошлые проверки", en: "Past tests", kk: "Өткен тексерулер" })}</h4><button type="button" aria-label={tx({ ru: "Очистить историю", en: "Clear the history", kk: "Тарихты тазалау" })} onClick={() => { savePast([]); setPast([]); }} className="press grid size-11 place-items-center rounded-xl text-muted"><Trash2 className="size-4" /></button></div>
                <ul>{past.slice(0, 8).map((row) => (
                  <li key={row.at} className="flex min-h-11 items-center gap-3 text-sm tabular-nums"><time className="flex-1 text-muted" dateTime={new Date(row.at).toISOString()}>{new Date(row.at).toLocaleString(locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</time><span>↓ {show(row.download)}</span><span>↑ {show(row.upload)}</span><span className="text-muted">{show(row.ping, 0)} {ms}</span></li>
                ))}</ul>
              </section>
            ) : null}
            <p className="px-1 text-xs leading-relaxed text-muted">{tx({ ru: "Проверяем линию до ближайшего узла Cloudflare. История хранится только в этом браузере. VPN и слабый Wi‑Fi снижают результат.", en: "We test the line to the nearest Cloudflare server. The history stays in this browser only. VPN and weak Wi‑Fi lower the result.", kk: "Cloudflare-дің ең жақын торабына дейінгі желі тексеріледі. Тарих тек осы браузерде сақталады. VPN мен әлсіз Wi‑Fi нәтижені төмендетеді." })}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
