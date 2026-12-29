import { useEffect, useState } from "react";
import { LockKeyhole } from "lucide-react";
import { toast } from "sonner";
import { readSeal, runSeal } from "@/lib/seal/seal-admin";

type State = Awaited<ReturnType<typeof readSeal>>;
/** Encryption of chats: whether the key is in place and how much of the old is sealed. */
export function SealCard() {
  const [now, setNow] = useState<State | null>(null);
  const [failed, setFailed] = useState(false);
  const [tail, setTail] = useState("");
  const [busy, setBusy] = useState(false);
  const live = now?.state === "running";
  useEffect(() => {
    let on = true;
    const pull = () => void readSeal().then((next) => { if (on) { setNow(next); setFailed(false); } }, () => { if (on) setFailed(true); });
    pull();
    const timer = live ? window.setInterval(pull, 4_000) : 0;
    return () => { on = false; window.clearInterval(timer); };
  }, [live]);
  async function start() {
    if (busy) return;
    setBusy(true);
    try { setNow(await runSeal({ data: { tail } })); setTail(""); toast("Шифрование старой переписки запущено"); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Не запустилось"); }
    finally { setBusy(false); }
  }
  const open = now ? now.messages.open + now.files.open : 0, all = now ? open + now.messages.sealed + now.files.sealed : 0;
  return (
    <section className="rounded-2xl border border-line bg-elev p-4" aria-label="Шифрование переписки">
      <h4 className="flex items-center gap-2 text-lg font-semibold"><LockKeyhole className="size-5 text-accent" aria-hidden />Шифрование переписки</h4>
      {!now ? <p className="mt-2 text-sm text-muted">{failed ? "Состояние не загрузилось. Обновите страницу." : "Проверяю…"}</p>
        : now.key !== "ok" ? <p className="mt-2 text-sm text-danger" role="alert">{now.key === "bad" ? "Ключ на сервере записан с ошибкой. Новые сообщения не отправляются, пока его не исправят." : "Ключа на сервере нет, сообщения сохраняются открытым текстом. Ключ создаёт команда обновления сервера."}</p>
          : <>
            <p className="mt-2 text-sm">Новые сообщения и файлы шифруются. Отпечаток ключа: <code className="font-mono text-xs">{now.print}</code></p>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-subtle"><div className="h-full bg-accent transition-[width]" style={{ width: `${all ? Math.round(((all - open) / all) * 100) : 100}%` }} /></div>
            <p className="mt-2 text-sm text-muted tabular-nums" role="status">Сообщения: {now.messages.sealed} зашифровано, {now.messages.open} открыто. Файлы: {now.files.sealed} зашифровано, {now.files.open} открыто.</p>
            {live ? <p className="mt-2 text-sm text-accent">Старая переписка шифруется. Страницу можно закрыть.</p>
              : open === 0 && now.state === "done" ? <p className="mt-2 text-sm text-ok">Готово, открытого текста в чатах не осталось. Старые копии базы, сделанные раньше, остаются открытыми.</p>
                : <form className="mt-3 grid gap-2" onSubmit={(event) => { event.preventDefault(); void start(); }}>
                  {now.note ? <p className="text-sm text-danger" role="alert">{now.note}</p> : null}
                  <p className="text-sm leading-relaxed text-muted">Сначала сохраните ключ в надёжном месте отдельно от сервера: без него переписку не прочитает никто. Посмотреть его на сервере: <code className="font-mono text-xs break-all">grep VVVION_CHAT_KEY /srv/vvvion/.env</code></p>
                  <label className="text-sm">Последние 6 знаков ключа<input className="field mt-1 max-w-48 font-mono" autoComplete="off" spellCheck={false} maxLength={8} value={tail} onChange={(event) => setTail(event.target.value)} /></label>
                  <button type="submit" disabled={busy || tail.trim().length < 6} className="press min-h-11 w-fit rounded-xl bg-accent px-4 text-sm font-medium text-accent-fg disabled:opacity-40">Зашифровать старую переписку</button>
                </form>}
          </>}
    </section>
  );
}
