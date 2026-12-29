import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Copy, KeyRound, Mail, ShieldCheck, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { qrArt } from "@/lib/auth/qr-art";
import { readSecondStep, runSecondStep, type SecondAnswer, type SecondAsk } from "@/lib/auth/second-step";
import { useTx } from "@/lib/lang";

type View = SecondAnswer["view"];
type Way = SecondAsk["way"];
type Step = { kind: "app" | "mail"; at: "password" | "code"; secret?: string; address?: string } | { kind: "off"; what: SecondAsk["what"] } | { kind: "spare" } | null;

function CodeField({ value, spare, label, onChange }: { value: string; spare?: boolean; label: string; onChange: (value: string) => void }) {
  return <label className="block text-sm text-muted">{label}<input className="field mt-1 font-mono text-lg tracking-[0.15em]" inputMode={spare ? "text" : "numeric"} autoComplete="one-time-code" autoCapitalize="none" spellCheck={false} maxLength={spare ? 14 : 7} value={value} onChange={(event) => onChange(spare ? event.target.value : event.target.value.replace(/\D/g, "").slice(0, 6))} /></label>;
}

/** The settings of the second step in the account. */
export function SecondStepCard() {
  const tx = useTx();
  const [view, setView] = useState<View | null>(null);
  const [step, setStep] = useState<Step>(null);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [way, setWay] = useState<Way>("app");
  const [codes, setCodes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { let on = true; void readSecondStep().then((next) => { if (on) setView(next); }, () => undefined); return () => { on = false; }; }, []);
  const picture = useMemo(() => step?.kind === "app" && step.address ? `data:image/svg+xml,${encodeURIComponent(qrArt(step.address))}` : "", [step]);
  if (!view) return null;
  function open(next: Step) { setStep(next); setPassword(""); setCode(""); setWay(view?.app ? "app" : view?.mail ? "mail" : "spare"); }
  async function run(ask: Partial<SecondAsk> & { action: SecondAsk["action"] }): Promise<SecondAnswer | null> {
    if (busy) return null;
    setBusy(true);
    try { const answer = await runSecondStep({ data: { password, code, way, ...ask } }); setView(answer.view); if (answer.codes) setCodes(answer.codes); return answer; }
    catch (error) { toast.error(error instanceof Error ? error.message : tx({ ru: "Не получилось", en: "It did not work", kk: "Болмады" })); return null; }
    finally { setBusy(false); }
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!step) return;
    if (step.kind === "app" && step.at === "password") { const done = await run({ action: "app-start" }); if (done) { setStep({ kind: "app", at: "code", secret: done.secret, address: done.address }); setPassword(""); } }
    else if (step.kind === "mail" && step.at === "password") { if (await run({ action: "mail-start" })) { setStep({ kind: "mail", at: "code" }); setPassword(""); } }
    else if (step.kind === "app" || step.kind === "mail") { if (await run({ action: step.kind === "app" ? "app-confirm" : "mail-confirm" })) { open(null); toast.success(tx({ ru: "Двухэтапная защита включена", en: "The second step is on", kk: "Екі кезеңді қорғау қосылды" })); } }
    else if (step.kind === "off") { if (await run({ action: "off", what: step.what })) { open(null); toast.success(tx({ ru: "Готово", en: "Done", kk: "Дайын" })); } }
    else if (await run({ action: "spare" })) open(null);
  }
  const copy = (text: string) => void navigator.clipboard.writeText(text).then(() => toast.success(tx({ ru: "Скопировано", en: "Copied", kk: "Көшірілді" })), () => toast.error(tx({ ru: "Не скопировалось", en: "Not copied", kk: "Көшірілмеді" })));
  const button = "press min-h-11 rounded-xl px-4 text-sm disabled:opacity-40";
  const passwordField = <label className="block text-sm text-muted">{tx({ ru: "Пароль аккаунта", en: "Account password", kk: "Аккаунт құпиясөзі" })}<input className="field mt-1" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>;
  const rows = [
    { id: "app" as const, icon: Smartphone, on: view.app, name: tx({ ru: "Код из приложения", en: "Code from an app", kk: "Қолданбадағы код" }), note: tx({ ru: "Google Authenticator, Яндекс Ключ, 1Password и другие. Работает без сети.", en: "Google Authenticator, 1Password and others. Works offline.", kk: "Google Authenticator, 1Password және басқалар. Желісіз жұмыс істейді." }) },
    { id: "mail" as const, icon: Mail, on: view.mail, name: tx({ ru: "Код по почте", en: "Code by email", kk: "Поштадағы код" }), note: view.email },
  ];
  return (
    <section className="mt-4 rounded-3xl border border-line bg-elev p-4" aria-label={tx({ ru: "Двухэтапная защита", en: "Second step", kk: "Екі кезеңді қорғау" })}>
      <p className="flex items-center gap-2 text-sm font-medium"><ShieldCheck className={`size-5 ${view.on ? "text-ok" : "text-muted"}`} aria-hidden />{tx({ ru: "Двухэтапная защита", en: "Second step", kk: "Екі кезеңді қорғау" })}<span className="ms-auto text-sm font-normal text-muted">{view.on ? tx({ ru: "Включена", en: "On", kk: "Қосулы" }) : tx({ ru: "Выключена", en: "Off", kk: "Өшірулі" })}</span></p>
      {!view.password ? <p className="mt-2 text-sm text-muted">{tx({ ru: "Вы входите без пароля. Сначала задайте его через «Забыли пароль» на странице входа.", en: "You sign in without a password. Set one with “Forgot password” on the sign-in page first.", kk: "Сіз құпиясөзсіз кіресіз. Алдымен кіру бетінде құпиясөз орнатыңыз." })}</p> : <>
        <p className="mt-1 text-sm leading-relaxed text-muted">{tx({ ru: "После пароля понадобится ещё и код. Чужой с вашим паролем не войдёт.", en: "After the password a code is needed too, so a stolen password is not enough.", kk: "Құпиясөзден кейін код та керек болады." })}</p>
        <ul className="mt-2">{rows.map(({ id, icon: Mark, on, name, note }) => <li key={id} className="flex min-h-14 items-center gap-3"><Mark className="size-5 shrink-0 text-muted" aria-hidden /><span className="min-w-0 flex-1"><span className="block text-sm font-medium">{name}</span><span className="block text-xs break-words text-muted">{note}</span></span>
          <button type="button" role="switch" aria-checked={on} aria-label={name} disabled={busy} onClick={() => open(on ? { kind: "off", what: id } : { kind: id, at: "password" })} className="press grid min-h-11 min-w-14 place-items-center"><span className={`flex h-7 w-12 items-center rounded-full p-1 transition-colors ${on ? "justify-end bg-accent" : "justify-start bg-subtle"}`}><span className={`size-5 rounded-full ${on ? "bg-accent-fg" : "bg-muted"}`} /></span></button></li>)}</ul>
        {step ? <form className="mt-3 grid gap-3 rounded-2xl bg-subtle p-3" onSubmit={(event) => void submit(event)}>
          {step.kind === "spare" || step.kind === "off" || step.at === "password" ? passwordField : null}
          {step.kind === "app" && step.at === "code" ? <><div className="grid justify-items-center gap-2 text-center"><img src={picture} alt={tx({ ru: "QR-код для приложения", en: "QR code for the app", kk: "Қолданбаға арналған QR" })} className="size-48 rounded-2xl bg-white" /><p className="text-sm text-muted">{tx({ ru: "Отсканируйте код в приложении или введите ключ вручную", en: "Scan it in the app or type the key by hand", kk: "Қолданбада сканерлеңіз не кілтті қолмен енгізіңіз" })}</p><button type="button" className="press inline-flex min-h-11 max-w-full items-center gap-2 rounded-xl px-2 font-mono text-xs break-all" onClick={() => copy(step.secret ?? "")}><Copy className="size-4 shrink-0" aria-hidden />{step.secret}</button><a className="text-sm text-accent underline" href={step.address}>{tx({ ru: "Открыть в приложении на этом устройстве", en: "Open in an app on this device", kk: "Осы құрылғыдағы қолданбада ашу" })}</a></div><CodeField value={code} label={tx({ ru: "Код из приложения", en: "Code from the app", kk: "Қолданбадағы код" })} onChange={setCode} /></> : null}
          {step.kind === "mail" && step.at === "code" ? <CodeField value={code} label={tx({ ru: "Код из письма", en: "Code from the email", kk: "Хаттағы код" })} onChange={setCode} /> : null}
          {step.kind === "off" ? <><div className="flex flex-wrap gap-2">{([["app", view.app, tx({ ru: "Приложение", en: "App", kk: "Қолданба" })], ["mail", view.mail, tx({ ru: "Почта", en: "Email", kk: "Пошта" })], ["spare", view.spare > 0, tx({ ru: "Резервный код", en: "Spare code", kk: "Қосалқы код" })]] as const).map(([id, there, name]) => there ? <button key={id} type="button" aria-pressed={way === id} className={`${button} ${way === id ? "bg-elev font-medium" : "text-muted"}`} onClick={() => { setWay(id); setCode(""); if (id === "mail") void run({ action: "mail-send" }).then((ok) => { if (ok) toast(tx({ ru: "Код отправлен на почту", en: "The code is in your email", kk: "Код поштаға жіберілді" })); }); }}>{name}</button> : null)}</div><CodeField value={code} spare={way === "spare"} label={tx({ ru: "Код подтверждения", en: "Confirmation code", kk: "Растау коды" })} onChange={setCode} /></> : null}
          <div className="flex flex-wrap gap-2"><button type="submit" disabled={busy} className={`${button} bg-accent font-medium text-accent-fg`}>{step.kind === "off" ? tx({ ru: "Выключить", en: "Turn off", kk: "Өшіру" }) : step.kind === "spare" ? tx({ ru: "Создать новые коды", en: "Make new codes", kk: "Жаңа кодтар жасау" }) : step.at === "password" ? tx({ ru: "Продолжить", en: "Continue", kk: "Жалғастыру" }) : tx({ ru: "Включить", en: "Turn on", kk: "Қосу" })}</button><button type="button" className={`${button} text-muted`} onClick={() => open(null)}>{tx({ ru: "Отмена", en: "Cancel", kk: "Бас тарту" })}</button></div>
        </form> : null}
        {codes ? <div className="mt-3 rounded-2xl border border-accent/40 p-3" role="status"><p className="flex items-center gap-2 text-sm font-medium"><KeyRound className="size-4 text-accent" aria-hidden />{tx({ ru: "Резервные коды", en: "Spare codes", kk: "Қосалқы кодтар" })}</p><p className="mt-1 text-sm text-muted">{tx({ ru: "Сохраните их сейчас, больше они не покажутся. Каждый сработает один раз, если телефона нет под рукой.", en: "Save them now, they will not be shown again. Each works once when the phone is not at hand.", kk: "Қазір сақтаңыз, қайта көрсетілмейді. Әрқайсысы бір рет жарамды." })}</p><ul className="mt-2 grid grid-cols-2 gap-1 font-mono text-sm">{codes.map((item) => <li key={item}>{item}</li>)}</ul><div className="mt-2 flex gap-2"><button type="button" className={`${button} bg-subtle`} onClick={() => copy(codes.join("\n"))}>{tx({ ru: "Скопировать", en: "Copy", kk: "Көшіру" })}</button><button type="button" className={`${button} text-muted`} onClick={() => setCodes(null)}>{tx({ ru: "Я сохранил", en: "I saved them", kk: "Сақтадым" })}</button></div></div> : null}
        {view.on && !step ? <div className="mt-2 flex flex-wrap gap-2 border-t border-line pt-2"><button type="button" className={`${button} text-muted`} onClick={() => open({ kind: "spare" })}>{tx({ ru: "Резервных кодов", en: "Spare codes", kk: "Қосалқы кодтар" })}: {view.spare}</button>{view.trusted ? <button type="button" disabled={busy} className={`${button} text-muted`} onClick={() => void run({ action: "forget" }).then((ok) => { if (ok) toast(tx({ ru: "Код спросим на всех устройствах", en: "Every device will be asked for a code", kk: "Барлық құрылғыдан код сұралады" })); })}>{tx({ ru: "Забыть устройства", en: "Forget devices", kk: "Құрылғыларды ұмыту" })}: {view.trusted}</button> : null}</div> : null}
      </>}
    </section>
  );
}

export type Ticket = { ticket: string; ways: Way[] };
/** The answer of a sign-in that waits for a code. */
export function ticketIn(data: unknown): Ticket | null {
  const row = data as { secondStep?: unknown; ticket?: unknown; ways?: unknown } | null;
  return row?.secondStep === true && typeof row.ticket === "string" && Array.isArray(row.ways) ? { ticket: row.ticket, ways: row.ways.filter((item): item is Way => item === "app" || item === "mail" || item === "spare") } : null;
}
async function ask(path: string, body: unknown): Promise<Response> {
  const response = await fetch(`/api/auth/${path}`, { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!response.ok) throw new Error((await response.json().catch(() => null) as { message?: string } | null)?.message || "Не получилось. Попробуйте ещё раз");
  return response;
}
/** The second step on the page of signing in. */
export function SecondStepForm({ held, onPassed, onBack }: { held: Ticket; onPassed: (response: Response) => Promise<void>; onBack: () => void }) {
  const tx = useTx();
  const [way, setWay] = useState<Way>(held.ways[0] ?? "app");
  const [code, setCode] = useState("");
  const [trust, setTrust] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  async function guard(work: () => Promise<void>) { if (busy) return; setBusy(true); try { await work(); } catch (error) { setCode(""); toast.error(error instanceof Error ? error.message : ""); } finally { setBusy(false); } }
  const letter = () => void guard(async () => { await ask("second-step/mail", { ticket: held.ticket }); setSent(true); toast(tx({ ru: "Код отправлен на почту", en: "The code is in your email", kk: "Код поштаға жіберілді" })); });
  const names: Record<Way, string> = { app: tx({ ru: "Приложение", en: "App", kk: "Қолданба" }), mail: tx({ ru: "Почта", en: "Email", kk: "Пошта" }), spare: tx({ ru: "Резервный код", en: "Spare code", kk: "Қосалқы код" }) };
  return (
    <div className="flex flex-col gap-4">
      <div><h2 className="text-3xl font-semibold tracking-tight">{tx({ ru: "Второй шаг", en: "Second step", kk: "Екінші кезең" })}</h2><p className="mt-2 text-sm text-muted">{way === "app" ? tx({ ru: "Введите шесть цифр из приложения-аутентификатора.", en: "Enter the six digits from your authenticator app.", kk: "Аутентификатордағы алты санды енгізіңіз." }) : way === "mail" ? tx({ ru: "Пришлём код на почту аккаунта.", en: "We will send a code to the account email.", kk: "Аккаунт поштасына код жібереміз." }) : tx({ ru: "Введите один из сохранённых резервных кодов.", en: "Enter one of your spare codes.", kk: "Сақталған қосалқы кодты енгізіңіз." })}</p></div>
      {held.ways.length > 1 ? <div className="flex gap-1 rounded-2xl bg-subtle p-1">{held.ways.map((id) => <button key={id} type="button" aria-pressed={way === id} className={`press min-h-11 flex-1 rounded-xl px-2 text-sm ${way === id ? "bg-elev font-medium" : "text-muted"}`} onClick={() => { setWay(id); setCode(""); if (id === "mail" && !sent) letter(); }}>{names[id]}</button>)}</div> : null}
      <form className="flex flex-col gap-3" onSubmit={(event) => { event.preventDefault(); void guard(async () => onPassed(await ask("second-step/pass", { ticket: held.ticket, way, code, trust }))); }}>
        <CodeField value={code} spare={way === "spare"} label={tx({ ru: "Код", en: "Code", kk: "Код" })} onChange={setCode} />
        <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" className="size-4 accent-current" checked={trust} onChange={(event) => setTrust(event.target.checked)} />{tx({ ru: "Не спрашивать здесь 30 дней", en: "Do not ask here for 30 days", kk: "Мұнда 30 күн сұрамау" })}</label>
        <button type="submit" disabled={busy || code.length < 6} className="press h-11 rounded-2xl bg-accent text-sm font-medium text-accent-fg disabled:opacity-40">{tx({ ru: "Войти", en: "Sign in", kk: "Кіру" })}</button>
      </form>
      {way === "mail" ? <button type="button" disabled={busy} className="press min-h-11 text-sm text-muted" onClick={letter}>{sent ? tx({ ru: "Прислать ещё раз", en: "Send again", kk: "Қайта жіберу" }) : tx({ ru: "Прислать код", en: "Send the code", kk: "Код жіберу" })}</button> : null}
      <button type="button" className="press min-h-11 text-sm text-muted" onClick={onBack}>{tx({ ru: "Вернуться ко входу", en: "Back to sign in", kk: "Кіруге оралу" })}</button>
    </div>
  );
}
