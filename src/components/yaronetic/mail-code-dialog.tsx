import { useEffect, useRef, useState, type ReactNode } from "react";
import { MailCheck } from "lucide-react";
import { pushBackLayer } from "@/lib/app-back";
import { useTx } from "@/lib/lang";

/** A dangerous action of an administrator: a letter with a code first, and only then the action itself. */
export function MailCodeDialog({ title, children, label, danger = false, send, run, onClose }: {
  title: string;
  children?: ReactNode;
  label: string;
  danger?: boolean;
  send: () => Promise<{ email: string }>;
  run: (code: string) => Promise<void>;
  onClose: () => void;
}) {
  const tx = useTx();
  const ref = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => pushBackLayer(onClose), [onClose]);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  useEffect(() => { if (email) field.current?.focus(); }, [email]);

  async function act(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try { await work(); } catch (cause) {
      setError(cause instanceof Error ? cause.message : tx({ ru: "Не получилось. Попробуйте ещё раз.", en: "It did not work. Try again.", kk: "Болмады. Қайталап көріңіз." }));
    } finally { setBusy(false); }
  }
  const ask = () => act(async () => { setEmail((await send()).email); setCode(""); });
  const confirm = () => act(async () => { await run(code); onClose(); });

  return (
    <dialog ref={ref} aria-label={title} onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-3xl border border-line bg-elev p-5 text-fg shadow-[var(--shadow)] backdrop:bg-black/55">
      <MailCheck className={danger ? "mb-3 size-6 text-danger" : "mb-3 size-6 text-accent"} aria-hidden="true" />
      <h2 className="text-lg font-semibold">{title}</h2>
      <div className="mt-2 space-y-2 break-words text-sm text-muted">{children}</div>
      <form className="mt-4" onSubmit={(event) => { event.preventDefault(); void (email ? confirm() : ask()); }}>
        {email ? <label className="grid gap-2 text-sm">
          <span>{tx({ ru: `Код отправлен на ${email}`, en: `The code was sent to ${email}`, kk: `Код ${email} мекенжайына жіберілді` })}</span>
          <input ref={field} className="field h-12 text-center font-mono text-xl tracking-[0.3em]" inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} />
        </label> : <p className="text-sm">{tx({ ru: "Пришлём код на почту вашего аккаунта. Без него ничего не начнётся.", en: "We will send a code to your account's e-mail. Nothing starts without it.", kk: "Аккаунтыңыздың поштасына код жібереміз. Онсыз ештеңе басталмайды." })}</p>}
        {error ? <p role="alert" className="mt-2 text-sm text-danger">{error}</p> : null}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button type="button" disabled={busy} className="press min-h-11 rounded-full border border-line px-4 text-sm disabled:opacity-40" onClick={onClose}>{tx({ ru: "Отмена", en: "Cancel", kk: "Бас тарту" })}</button>
          {email ? <button type="button" disabled={busy} className="press min-h-11 rounded-full border border-line px-4 text-sm disabled:opacity-40" onClick={() => void ask()}>{tx({ ru: "Новый код", en: "New code", kk: "Жаңа код" })}</button> : null}
          <button type="submit" disabled={busy || (Boolean(email) && code.length !== 6)} className={`press min-h-11 rounded-full px-5 text-sm font-semibold disabled:opacity-40 ${danger && email ? "border border-danger/50 text-danger" : "bg-accent text-accent-fg"}`}>
            {busy ? tx({ ru: "Подождите…", en: "Wait…", kk: "Күтіңіз…" }) : email ? label : tx({ ru: "Получить код", en: "Get the code", kk: "Код алу" })}
          </button>
        </div>
      </form>
    </dialog>
  );
}
