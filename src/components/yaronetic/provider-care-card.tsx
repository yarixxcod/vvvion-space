import { useEffect, useState } from "react";
import { toast } from "sonner";
import { readProviderCare, restoreProvider, saveProviderCare, type CareRow, type ProviderCare } from "@/lib/social/provider-care";
import { PageLoader } from "./page-loader";
import { SectionUnavailable } from "./section-unavailable";

const REASONS: Record<string, string> = {
  "401": "ключ не принят", "402": "закончились деньги", "403": "доступ запрещён", "404": "модель или адрес не найдены",
  network: "нет соединения", timeout: "не отвечает", stream: "обрывает ответ", empty: "пустые ответы",
};
const when = (value: string) => new Date(value).toLocaleString("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** Limits for the automatic care of chat providers, and an undo for each decision. */
export function ProviderCareCard({ onRestored }: { onRestored: () => void }) {
  const [care, setCare] = useState<ProviderCare | null>(null);
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    setFailed(false);
    readProviderCare().then((next) => { if (live) setCare(next); }, () => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [round]);
  if (!care) return failed ? <SectionUnavailable network={false} retry={() => setRound((n) => n + 1)} /> : <PageLoader compact />;

  async function run(action: () => Promise<ProviderCare>, done: string, after?: () => void) {
    if (busy) return;
    setBusy(true);
    try {
      setCare(await action());
      toast(done);
      after?.();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Не удалось сохранить");
    } finally { setBusy(false); }
  }
  const list = (title: string, rows: CareRow[], label: string) => rows.length ? (
    <div className="mt-3">
      <h5 className="text-xs font-semibold text-muted">{title}</h5>
      <ul className="divide-y divide-line">
        {rows.map((row) => (
          <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <div className="min-w-0 text-sm">
              <p className="break-words font-medium">{row.model}</p>
              <p className="break-all text-xs text-muted">{[row.host, row.upstream, when(row.at), row.reason ? REASONS[row.reason] ?? `ошибка ${row.reason}` : ""].filter(Boolean).join(" · ")}</p>
            </div>
            <button type="button" disabled={busy} className="press min-h-11 rounded-xl border border-line px-3 text-sm disabled:opacity-40"
              onClick={() => void run(() => restoreProvider({ data: row.id }), "Провайдер возвращён", onRestored)}>{label}</button>
          </li>
        ))}
      </ul>
    </div>
  ) : null;
  const field = "mt-1 field";
  return (
    <form className="rounded-2xl border border-line bg-elev p-3" onSubmit={(event) => {
      event.preventDefault();
      void run(() => saveProviderCare({ data: { enabled: care.enabled, pauseHours: care.pauseHours, removeDays: care.removeDays } }), "Сохранено");
    }}>
      <h4 className="text-sm font-medium">Неработающие провайдеры</h4>
      <p className="mt-1 text-xs text-muted">Если провайдер только выдаёт ошибки, он сначала уходит в конец очереди, а потом удаляется. Один успешный ответ сбрасывает счёт. Лимит запросов (429) поломкой не считается. Последний рабочий провайдер модели не удаляется.</p>
      <label className="mt-2 flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" checked={care.enabled} onChange={(event) => setCare({ ...care, enabled: event.target.checked })} />Следить автоматически
      </label>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="text-xs text-faint">Отодвинуть после часов ошибок
          <input className={field} type="number" required min={1} max={168} disabled={!care.enabled} value={care.pauseHours} onChange={(event) => setCare({ ...care, pauseHours: Number(event.target.value) })} />
        </label>
        <label className="text-xs text-faint">Удалить после дней ошибок
          <input className={field} type="number" required min={1} max={90} disabled={!care.enabled} value={care.removeDays} onChange={(event) => setCare({ ...care, removeDays: Number(event.target.value) })} />
        </label>
      </div>
      <button type="submit" disabled={busy} className="press mt-3 min-h-11 rounded-xl bg-accent px-4 text-sm font-medium text-accent-fg disabled:opacity-40">Сохранить</button>
      {list("Отодвинуты сейчас", care.paused, "Вернуть в очередь")}
      {list("Удалены за 30 дней", care.removed, "Восстановить")}
    </form>
  );
}
