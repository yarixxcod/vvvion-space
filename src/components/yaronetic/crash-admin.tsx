import { useEffect, useState } from "react";
import { Bug, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { appCrashes, dropCrash } from "@/lib/crash/crash.fn";
import type { CrashRow } from "@/lib/crash/crash.server";

const KIND: Record<string, string> = { crash: "Вылет", anr: "Завис", native: "Вылет системной части" };
/** Where the app falls and on which phones. Only Russian, like the whole admin panel. */
export function CrashAdmin() {
  const [rows, setRows] = useState<CrashRow[] | null>(null), [failed, setFailed] = useState(false);
  useEffect(() => { appCrashes().then(setRows, () => setFailed(true)); }, []);
  const day = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  return <section className="mt-4 rounded-3xl border border-line bg-elev p-4">
    <h3 className="flex items-center gap-2 font-semibold"><Bug className="size-5 text-accent" aria-hidden />Вылеты приложения</h3>
    <p className="mt-1 text-sm text-muted">Приложение 4.26 и новее само присылает место ошибки в коде и модель телефона, без имён и переписки.</p>
    {failed ? <p className="mt-3 text-sm text-danger">Список не загрузился</p> : rows === null ? <p className="mt-3 text-sm text-muted">Загружаю…</p> : rows.length === 0 ? <p className="mt-3 text-sm">За 90 дней вылетов не было.</p>
      : <ul className="mt-3 grid gap-2">{rows.map((row) => <li key={row.mark + row.version} className="rounded-2xl bg-subtle p-3"><details><summary className="cursor-pointer text-sm"><b>{KIND[row.kind] ?? row.kind}, версия {row.version}, раз: {row.times}</b><span className="mt-1 block break-all font-mono text-xs">{row.place}</span><span className="mt-1 block text-xs text-muted">{day.format(new Date(row.lastAt))}, {row.device}, {row.system}</span></summary>
        <pre className="mt-2 max-h-72 overflow-auto rounded-xl bg-bg p-3 text-xs">{row.trace}</pre>
        <button type="button" className="press mt-2 flex min-h-11 items-center gap-2 text-sm text-danger" onClick={() => void dropCrash({ data: row.mark }).then(setRows, () => toast.error("Не удалилось"))}><Trash2 className="size-4" aria-hidden />Исправлено, убрать</button></details></li>)}</ul>}
  </section>;
}
