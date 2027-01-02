import { useEffect, useRef, useState } from "react";
import { Check, Copy, ExternalLink, Eye, EyeOff, LogOut, Music2, RefreshCw, X } from "lucide-react";
import { toast } from "sonner";
import { Spinner } from "@/components/yaronetic/spinner";
import { onlineAccount, onlineBegin, onlineChange, onlineCheck, onlinePoll, type OnlineCheck, type OnlineState } from "@/lib/music/online";

const words = (error: unknown) => (error instanceof Error && error.message ? error.message : "Не получилось");
type Code = { code: string; url: string; every: number; until: number };

/** The own account of the third-party API. The sign-in happens on the page of the service; here only its short code is shown. */
export function OnlineAdmin() {
  const [now, setNow] = useState<OnlineState | null>(null);
  const [failed, setFailed] = useState(false);
  const [code, setCode] = useState<Code | null>(null);
  const [steps, setSteps] = useState<OnlineCheck[] | null>(null);
  const [busy, setBusy] = useState("");
  const [sure, setSure] = useState(false);
  const gone = useRef(false);
  useEffect(() => { gone.current = false; onlineAccount().then((next) => { if (!gone.current) setNow(next); }, () => { if (!gone.current) setFailed(true); }); return () => { gone.current = true; }; }, []);

  async function check() {
    setBusy("check");
    try { const next = await onlineCheck(); if (gone.current) return; setSteps(next.steps); setNow(next.state); } catch (error) { toast.error(words(error)); }
    setBusy("");
  }
  async function begin() {
    setBusy("begin"); setSteps(null);
    try { const given = await onlineBegin(); if (!gone.current) setCode({ code: given.code, url: given.url, every: given.every, until: Date.now() + given.seconds * 1000 }); } catch (error) { toast.error(words(error)); }
    setBusy("");
  }
  async function change(op: "show" | "hide" | "drop", said: string) {
    setBusy(op);
    try { const next = await onlineChange({ data: { op } }); if (gone.current) return; setNow(next); setSure(false); if (op === "drop") setSteps(null); toast.success(said); } catch (error) { toast.error(words(error)); }
    setBusy("");
  }
  // While the code is on the screen, the site asks whether it has been confirmed.
  useEffect(() => {
    if (!code) return;
    let stop = false, timer = 0;
    const ask = async () => {
      if (stop) return;
      if (Date.now() > code.until) { setCode(null); toast.error("Код устарел. Получите новый"); return; }
      try {
        const next = await onlinePoll();
        if (stop) return;
        if (next.done) { setCode(null); setNow(next.state); toast.success("Аккаунт подключён"); void check(); return; }
      } catch (error) { if (!stop) { setCode(null); toast.error(words(error)); } return; }
      timer = window.setTimeout(() => void ask(), code.every * 1000);
    };
    timer = window.setTimeout(() => void ask(), code.every * 1000);
    return () => { stop = true; window.clearTimeout(timer); };
  }, [code]);

  const button = "press flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line px-4 text-sm font-medium disabled:opacity-40 [&>svg]:size-4";
  return <section className="space-y-4 rounded-3xl border border-line bg-elev p-4" aria-label="Сторонний API">
    <div className="flex items-start gap-3"><span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-accent/15 text-accent"><Music2 className="size-5" aria-hidden /></span>
      <div className="min-w-0 flex-1"><h3 className="font-medium">Сторонний API</h3>
        <p className="text-sm text-muted">{now?.connected ? [now.login || "Аккаунт подключён", now.plus ? "подписка есть" : ""].filter(Boolean).join(", ") : "Ваш аккаунт для Слушальни на сайте и в приложении."}</p></div></div>
    {failed ? <p className="text-sm text-danger" role="alert">Раздел не открылся. Обновите страницу.</p> : !now ? <Spinner /> : null}
    {code ? <div className="space-y-3 rounded-2xl border border-line bg-subtle p-4 text-center" role="status">
      <p className="text-sm text-muted">Откройте страницу сервиса, войдите и введите код</p>
      <p className="select-all font-mono text-3xl font-semibold tracking-[.18em]">{code.code}</p>
      <div className="flex flex-wrap justify-center gap-2">
        <a className="press flex min-h-11 items-center gap-2 rounded-xl bg-accent px-4 text-sm font-medium text-accent-fg [&>svg]:size-4" href={code.url} target="_blank" rel="noreferrer noopener"><ExternalLink aria-hidden />Открыть страницу входа</a>
        <button type="button" className={button} onClick={() => void navigator.clipboard?.writeText(code.code).then(() => toast("Код скопирован"), () => undefined)}><Copy aria-hidden />Скопировать</button>
        <button type="button" className={button} onClick={() => setCode(null)}><X aria-hidden />Отмена</button></div>
      <p className="flex items-center justify-center gap-2 text-xs text-muted"><Spinner />Жду подтверждения</p>
    </div> : null}
    {now && !now.connected && !code ? <button type="button" disabled={Boolean(busy)} className="press flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 text-sm font-medium text-accent-fg disabled:opacity-40" onClick={() => void begin()}>{busy === "begin" ? <Spinner /> : null}Подключить аккаунт</button> : null}
    {now?.connected && !code ? <>
      <button type="button" role="switch" aria-checked={now.shown} disabled={Boolean(busy)} onClick={() => void change(now.shown ? "hide" : "show", now.shown ? "Музыка скрыта" : "Музыка включена")} className="press flex min-h-14 w-full items-center gap-3 rounded-2xl border border-line px-4 py-3 text-left">
        {now.shown ? <Eye className="size-5 text-accent" aria-hidden /> : <EyeOff className="size-5 text-muted" aria-hidden />}
        <span className="min-w-0 flex-1 text-sm font-medium">{now.shown ? "Включена" : "Скрыта"}<span className="block text-xs font-normal text-muted">{now.shown ? "Чарт, поиск, волна и песни в карточках исполнителей" : "В Слушальне её нет, песни не играют"}</span></span>
        <span aria-hidden className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${now.shown ? "bg-accent" : "bg-subtle"}`}><i className={`absolute top-1 size-5 rounded-full bg-elev transition-[inset-inline-start] ${now.shown ? "start-6" : "start-1"}`} /></span>
      </button>
      {now.trouble ? <p className="text-sm text-danger" role="alert">{now.trouble}</p> : null}
      {steps ? <ul className="space-y-2">{steps.map((step) => <li key={step.name} className="flex items-start gap-2 text-sm">{step.ok ? <Check className="mt-0.5 size-4 shrink-0 text-ok" aria-label="Работает" /> : <X className="mt-0.5 size-4 shrink-0 text-danger" aria-label="Не работает" />}<span><b className="font-medium">{step.name}</b>: {step.text}</span></li>)}</ul> : null}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={Boolean(busy)} className={button} onClick={() => void check()}>{busy === "check" ? <Spinner /> : <RefreshCw aria-hidden />}Проверить</button>
        <button type="button" disabled={Boolean(busy)} className={`${button} text-danger`} onClick={() => { if (sure) void change("drop", "Аккаунт отключён"); else setSure(true); }}><LogOut aria-hidden />{sure ? "Точно отключить?" : "Отключить аккаунт"}</button></div>
    </> : null}
    <p className="text-xs text-muted">Музыку слышит только тот, кто подключил аккаунт: подписка личная. Песни играют по сети и не сохраняются на сервере и в телефоне. Вход хранится зашифрованным. Способ неофициальный, Сервис может его закрыть, поэтому лучше взять отдельный аккаунт.</p>
  </section>;
}
