import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { authClient } from "@/lib/auth/client";
import { safeAppPath } from "@/lib/auth/safe-path";
import { ui } from "@/lib/i18n";
import { txNow, useLang } from "@/lib/lang";
import { SecretInput } from "@/components/yaronetic/secret-input";
import { LegalDialog } from "@/components/yaronetic/legal-document";
import { listPublicLegal, type LegalCopy } from "@/lib/legal/documents";
import { GoogleEntry } from "@/components/yaronetic/google-entry";
import { useGoogleEntry } from "@/lib/auth/use-google-oidc";
import { SecondStepForm, ticketIn, type Ticket } from "@/components/yaronetic/second-step";
import { HumanCheck } from "@/components/yaronetic/human-check";
import { confirmMailCode, confirmPasswordCode, requestPasswordCode, sendConfirmCode } from "@/lib/mail/codes";

const BEARER_KEY = "grok-auth.bearer-token";

function explain(error: { message?: string; code?: string; status?: number } | null | undefined) {
  const code = error?.code ?? "";
  const message = error?.message ?? "";
  if (code === "USER_ALREADY_EXISTS" || /already exists/i.test(message)) {
    return txNow({ ru: "Такая почта уже есть. Войдите.", en: "That email already exists. Sign in.", kk: "Мұндай пошта бар. Кіріңіз." });
  }
  if (code === "INVALID_EMAIL_OR_PASSWORD" || error?.status === 401 || /invalid email or password/i.test(message)) {
    return txNow({ ru: "Неверная почта или пароль.", en: "Wrong email or password.", kk: "Пошта немесе құпия сөз қате." });
  }
  if (/password/i.test(message) && /(short|least|8)/i.test(message)) {
    return txNow({ ru: "Пароль не короче 8 символов.", en: "The password must be at least 8 characters.", kk: "Құпия сөз 8 таңбадан кем болмасын." });
  }
  if (/invalid email/i.test(message)) return txNow({ ru: "Нужен адрес почты.", en: "Enter an email address.", kk: "Пошта мекенжайы керек." });
  if (/invalid origin/i.test(message)) return txNow({ ru: "Не удалось войти с этой страницы.", en: "Could not sign in from this page.", kk: "Бұл беттен кіру болмады." });
  if (/email.*verif|не подтверж/i.test(`${code} ${message}`)) {
    return txNow({ ru: "Сначала подтвердите почту.", en: "Verify your email first.", kk: "Алдымен поштаны растаңыз." });
  }
  if (/too many|слишком много попыток|временно закрыт/i.test(message)) {
    return message.includes("Слишком") || message.includes("закрыт")
      ? message
      : txNow({ ru: "Слишком много попыток. Подождите и попробуйте снова.", en: "Too many attempts. Wait and try again.", kk: "Тым көп әрекет. Күтіп, қайта көріңіз." });
  }
  if (/робот|not a robot|captcha/i.test(message) || (error?.status === 400 && !message)) {
    return txNow({ ru: "Подтвердите, что вы не робот. Если галочка уже стояла, поставьте её ещё раз.", en: "Confirm that you are not a robot. If the box was already checked, check it again.", kk: "Робот емес екеніңізді растаңыз. Белгі тұрса, қайта қойыңыз." });
  }
  return message || txNow({ ru: "Не удалось войти", en: "Could not sign in", kk: "Кіру болмады" });
}

async function keepSession(response: Response) {
  const token = response.headers.get("set-auth-token");
  if (token) {
    try {
      sessionStorage.setItem(BEARER_KEY, token);
    } catch {
      /* preview storage can be blocked */
    }
  }
  await authClient.getSession();
}

export function AuthForm({
  locked = false,
  onComplete,
  redirectTo,
  start = "up",
}: {
  start?: "up" | "in";
  locked?: boolean;
  onComplete?: () => void;
  redirectTo?: string;
}) {
  const google = useGoogleEntry();
  const [showGooglePending, setShowGooglePending] = useState(true);
  const [documents, setDocuments] = useState<LegalCopy | null | undefined>(undefined);
  const [legalError, setLegalError] = useState(false);
  const [legalRequest, setLegalRequest] = useState(0);
  const [agreed, setAgreed] = useState(false);
  const [documentOpen, setDocumentOpen] = useState<"privacy" | "terms" | null>(null);
  const [mode, setMode] = useState<"up" | "in" | "reset">(start);
  const [step, setStep] = useState<"ask" | "code">("ask");
  const [held, setHeld] = useState<Ticket | null>(null);
  const [mailIn, setMailIn] = useState<"no" | "ask" | "code">("no");
  const [verifyEmail, setVerifyEmail] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [proof, setProof] = useState("");
  const [resetKey, setResetKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const lang = useLang();
  const navigate = useNavigate();

  const legalCopy = {
    ru: { terms: "Правила использования", privacy: "Политика конфиденциальности", agree: "Принимаю правила использования", retry: "Повторить загрузку документов" },
    en: { terms: "Terms of use", privacy: "Privacy policy", agree: "I accept the terms of use", retry: "Retry loading documents" },
    kk: { terms: "Пайдалану ережелері", privacy: "Құпиялылық саясаты", agree: "Пайдалану ережелерін қабылдаймын", retry: "Құжаттарды қайта жүктеу" },
  }[lang];

  useEffect(() => {
    if (mode !== "up") return;
    let active = true;
    void listPublicLegal().then((value) => {
      if (active) { setDocuments(value); setLegalError(false); }
    }).catch(() => { if (active) setLegalError(true); });
    return () => { active = false; };
  }, [mode, legalRequest]);

  async function enter() {
    const session = await authClient.getSession();
    if (!session.data?.user) {
      throw new Error(txNow({ ru: "Не удалось войти", en: "Could not sign in", kk: "Кіру болмады" }));
    }
    const { appWidgetSessionChanged } = await import("@/lib/app-bridge");
    appWidgetSessionChanged();
    onComplete?.();
    if (redirectTo !== undefined) await navigate({ href: safeAppPath(redirectTo), replace: true });
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const login = email.trim().toLowerCase();
    if (!login.includes("@")) {
      toast.error(txNow({ ru: "Нужен адрес почты.", en: "Enter an email address.", kk: "Пошта мекенжайы керек." }));
      return;
    }
    if (password.length < 8) {
      toast.error(txNow({ ru: "Пароль не короче 8 символов.", en: "The password must be at least 8 characters.", kk: "Құпия сөз 8 таңбадан кем болмасын." }));
      return;
    }
    if (!proof) {
      toast.error(txNow({ ru: "Подтвердите, что вы не робот.", en: "Confirm that you are not a robot.", kk: "Робот емес екеніңізді растаңыз." }));
      return;
    }
    if (mode === "up" && (documents === undefined || (documents && !agreed))) return;
    setBusy(true);
    try {
      if (mode === "up") {
        const display = name.trim();
        if (display.length < 1 || display.length > 40) {
          toast.error(txNow({ ru: "Логин — от 1 до 40 символов.", en: "The login must be 1 to 40 characters.", kk: "Логин 1-ден 40 таңбаға дейін." }));
          setBusy(false);
          return;
        }
        let kept: Promise<void> = Promise.resolve();
        const { error } = await authClient.signUp.email({
          email: login,
          password,
          name: display,
          fetchOptions: {
            headers: { "x-captcha": proof, ...(documents ? { "x-vvvion-legal-version": documents.id } : {}) },
            onSuccess: (ctx) => {
              kept = keepSession(ctx.response);
            },
          },
        });
        if (error?.message === "LEGAL_VERSION_REQUIRED") {
          setAgreed(false);
          setDocuments(undefined);
          setLegalRequest((value) => value + 1);
          throw new Error(txNow({ ru: "Документы обновились. Ознакомьтесь с новой редакцией.", en: "The documents changed. Review the current version.", kk: "Құжаттар жаңартылды. Жаңа нұсқамен танысыңыз." }));
        }
        if (error) throw new Error(explain(error));
        await kept;
        toast.success(txNow({ ru: "Аккаунт создан! Осталось подтвердить почту.", en: "Account created! Verify your email to continue.", kk: "Аккаунт ашылды! Поштаны растаңыз." }));
        setVerifyEmail(true);
        setCode("");
        try {
          await sendConfirmCode();
          toast.success(txNow({ ru: "Код подтверждения отправлен на почту.", en: "Verification code sent to your email.", kk: "Растау коды поштаға жіберілді." }));
        } catch (err) {
          toast.error(err instanceof Error ? err.message : "Не удалось отправить код. Нажмите «Отправить ещё раз».");
        }
        return;
      } else {
        let kept: Promise<void> = Promise.resolve();
        const { data, error } = await authClient.signIn.email({
          email: login,
          password,
          fetchOptions: {
            headers: { "x-captcha": proof },
            onSuccess: (ctx) => {
              if (ctx.response.headers.get("set-auth-token")) kept = keepSession(ctx.response);
            },
          },
        });
        if (error) throw new Error(explain(error));
        const wait = ticketIn(data);
        if (wait) { setHeld(wait); setPassword(""); setProof(""); setResetKey((value) => value + 1); return; }
        await kept;
        toast.success(txNow({ ru: "Вы вошли в аккаунт.", en: "Signed in successfully.", kk: "Аккаунтқа кірдіңіз." }));
        await enter();
      }
    } catch (err) {
      setProof("");
      setResetKey((value) => value + 1);
      toast.error(err instanceof Error ? err.message : txNow({ ru: "Не удалось войти", en: "Could not sign in", kk: "Кіру болмады" }));
    } finally {
      setBusy(false);
    }
  }

  async function passed(response: Response) {
    await keepSession(response);
    toast.success(txNow({ ru: "Вы вошли в аккаунт.", en: "Signed in successfully.", kk: "Аккаунтқа кірдіңіз." }));
    await enter();
  }
  /** Signing in without a password: a letter with a code, then the code. */
  async function mailEnter(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const body = { email: email.trim().toLowerCase(), ...(mailIn === "code" ? { code } : {}) };
      const response = await fetch(`/api/auth/mail-in/${mailIn === "code" ? "finish" : "start"}`, { method: "POST", credentials: "include", headers: { "content-type": "application/json", ...(proof ? { "x-captcha": proof } : {}) }, body: JSON.stringify(body) });
      const answer = await response.clone().json().catch(() => null) as { message?: string } | null;
      if (!response.ok) throw new Error(explain({ message: answer?.message, status: response.status === 401 ? 400 : response.status }));
      if (mailIn === "ask") { setMailIn("code"); setCode(""); return; }
      const wait = ticketIn(answer);
      if (wait) { setHeld(wait); setMailIn("no"); return; }
      await passed(response);
    } catch (err) {
      setProof(""); setResetKey((value) => value + 1);
      toast.error(err instanceof Error ? err.message : txNow({ ru: "Не удалось войти", en: "Could not sign in", kk: "Кіру болмады" }));
    } finally { setBusy(false); }
  }

  async function verifyCode(event: FormEvent) {
    event.preventDefault();
    if (busy || code.trim().length !== 6) return;
    setBusy(true);
    try {
      await confirmMailCode({ data: { code: code.trim() } });
      toast.success(txNow({ ru: "Почта подтверждена. Добро пожаловать!", en: "Email verified. Welcome!", kk: "Пошта расталды. Қош келдіңіз!" }));
      window.dispatchEvent(new Event("vvvion:email-verified"));
      await enter();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Неверный или просроченный код");
    } finally {
      setBusy(false);
    }
  }

  async function resendVerification() {
    if (busy) return;
    setBusy(true);
    try {
      await sendConfirmCode();
      toast.success(txNow({ ru: "Новый код отправлен.", en: "A new code was sent.", kk: "Жаңа код жіберілді." }));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Не удалось отправить код");
    } finally {
      setBusy(false);
    }
  }

  if (verifyEmail) {
    return (
      <div className="flex flex-col gap-4">
        <div>
          <h2 className="font-serif text-3xl tracking-tight">Подтвердите почту</h2>
          <p className="mt-2 text-sm text-muted">Аккаунт создан. Мы отправили шестизначный код на <strong className="text-fg">{email.trim().toLowerCase()}</strong>. После подтверждения откроется персонализация.</p>
        </div>
        <form className="flex flex-col gap-3" onSubmit={(event) => void verifyCode(event)}>
          <label className="flex flex-col gap-1 text-xs text-faint">
            Код из письма
            <input className="field font-mono text-center text-xl tracking-[0.3em]" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} />
          </label>
          <button type="submit" disabled={busy || code.length !== 6} className="press h-11 rounded-2xl bg-accent text-sm font-medium text-accent-fg disabled:opacity-40">{busy ? "Проверяем…" : "Подтвердить и продолжить"}</button>
        </form>
        <button type="button" disabled={busy} className="press h-10 text-sm text-muted disabled:opacity-40" onClick={() => void resendVerification()}>Отправить код ещё раз</button>
      </div>
    );
  }

  if (held) return <SecondStepForm held={held} onPassed={passed} onBack={() => setHeld(null)} />;
  if (mailIn !== "no") {
    return (
      <div className="flex flex-col gap-4">
        <div>
          <h2 className="text-3xl font-semibold tracking-tight">{txNow({ ru: "Вход по коду", en: "Sign in with a code", kk: "Кодпен кіру" })}</h2>
          <p className="mt-2 text-sm text-muted">{mailIn === "ask" ? txNow({ ru: "Пришлём код на почту аккаунта, пароль не нужен.", en: "We will email a code, no password needed.", kk: "Поштаға код жібереміз, құпия сөз керек емес." }) : txNow({ ru: "Если такой аккаунт есть, код уже в письме. Он действует 15 минут.", en: "If the account exists, the code is in the email. It lasts 15 minutes.", kk: "Аккаунт бар болса, код хатта. Ол 15 минут жарамды." })}</p>
        </div>
        <form className="flex flex-col gap-2" onSubmit={(event) => void mailEnter(event)}>
          {mailIn === "ask" ? <>
            <label className="flex flex-col gap-1 text-xs text-faint">{ui(lang, "login")}<input className="field" type="email" value={email} autoComplete="username" placeholder="name@mail.com" onChange={(event) => setEmail(event.target.value)} /></label>
            <HumanCheck resetKey={resetKey} onPayload={setProof} />
          </> : <label className="flex flex-col gap-1 text-xs text-faint">{ui(lang, "codeFromMail")}<input className="field font-mono tracking-[0.2em]" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} /></label>}
          <button type="submit" disabled={busy || (mailIn === "ask" ? !proof || !email.includes("@") : code.length !== 6)} className="press mt-1 h-11 rounded-2xl bg-accent text-sm font-medium text-accent-fg disabled:opacity-40">{busy ? ui(lang, "wait") : mailIn === "ask" ? ui(lang, "sendCode") : ui(lang, "enter")}</button>
        </form>
        <button type="button" className="press h-11 text-sm text-muted" onClick={() => { setMailIn("no"); setCode(""); }}>{ui(lang, "backToSignIn")}</button>
      </div>
    );
  }

  async function sendReset(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const login = email.trim().toLowerCase();
    if (!login.includes("@")) {
      toast.error(txNow({ ru: "Напишите почту, с которой входили.", en: "Enter the email you used to sign in.", kk: "Кірген поштаны жазыңыз." }));
      return;
    }
    if (!proof) {
      toast.error(txNow({ ru: "Подтвердите, что вы не робот.", en: "Confirm that you are not a robot.", kk: "Робот емес екеніңізді растаңыз." }));
      return;
    }
    setBusy(true);
    try {
      await requestPasswordCode({ data: { email: login, proof } });
      setProof("");
      setResetKey((value) => value + 1);
      setStep("code");
      toast(txNow({ ru: "Если адрес есть в аккаунте, код уже в письме.", en: "If the address belongs to an account, the code is already in the email.", kk: "Мекенжай аккаунтта болса, код хатта." }));
    } catch (err) {
      setProof("");
      setResetKey((value) => value + 1);
      toast.error(err instanceof Error ? err.message : txNow({ ru: "Не удалось отправить код", en: "Could not send the code", kk: "Код жіберілмеді" }));
    } finally {
      setBusy(false);
    }
  }

  async function saveReset(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (password.length < 8) {
      toast.error(txNow({ ru: "Пароль не короче 8 символов.", en: "The password must be at least 8 characters.", kk: "Құпия сөз 8 таңбадан кем болмасын." }));
      return;
    }
    if (!proof) {
      toast.error(txNow({ ru: "Подтвердите, что вы не робот.", en: "Confirm that you are not a robot.", kk: "Робот емес екеніңізді растаңыз." }));
      return;
    }
    setBusy(true);
    try {
      await confirmPasswordCode({ data: { email: email.trim().toLowerCase(), code, password, proof } });
      setPassword("");
      setCode("");
      setStep("ask");
      setMode("in");
      setProof("");
      setResetKey((value) => value + 1);
      toast(txNow({ ru: "Пароль обновлён. Войдите с новым.", en: "Password updated. Sign in with the new one.", kk: "Құпия сөз жаңарды. Жаңасымен кіріңіз." }));
    } catch (err) {
      setProof("");
      setResetKey((value) => value + 1);
      toast.error(err instanceof Error ? err.message : txNow({ ru: "Не удалось сменить пароль", en: "Could not change the password", kk: "Құпия сөзді ауыстыру болмады" }));
    } finally {
      setBusy(false);
    }
  }

  if (mode === "reset") {
    return (
      <div className="flex flex-col gap-4">
        <div>
          <h2 className="font-serif text-3xl tracking-tight">{txNow({ ru: "Восстановление", en: "Recovery", kk: "Қалпына келтіру" })}</h2>
          <p className="mt-2 text-sm text-muted">
            {step === "ask"
              ? ui(lang, "resetAsk")
              : txNow({ ru: "Введите код из письма и новый пароль. Код действует 15 минут.", en: "Enter the code from the email and a new password. The code lasts 15 minutes.", kk: "Хаттағы код пен жаңа құпия сөзді жазыңыз. Код 15 минут жарамды." })}
          </p>
        </div>
        {step === "ask" ? (
          <form className="flex flex-col gap-2" onSubmit={(event) => void sendReset(event)}>
            <label className="flex flex-col gap-1 text-xs text-faint">
              {ui(lang, "login")}
              <input className="field" type="email" value={email} autoComplete="username" placeholder="name@mail.com" onChange={(event) => setEmail(event.target.value)} />
            </label>
            <HumanCheck resetKey={resetKey} onPayload={setProof} />
            <button type="submit" disabled={busy} className="press mt-1 h-11 rounded-2xl bg-accent text-sm font-medium text-accent-fg disabled:opacity-40">
              {busy ? ui(lang, "wait") : ui(lang, "sendCode")}
            </button>
          </form>
        ) : (
          <form className="flex flex-col gap-2" onSubmit={(event) => void saveReset(event)}>
            <label className="flex flex-col gap-1 text-xs text-faint">
              {ui(lang, "codeFromMail")}
              <input className="field font-mono tracking-[0.2em]" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(event) => setCode(event.target.value)} />
            </label>
            <label className="flex flex-col gap-1 text-xs text-faint">
              {ui(lang, "newPassword")}
              <SecretInput value={password} autoComplete="new-password" maxLength={128} label={ui(lang, "newPassword")} onChange={setPassword} />
            </label>
            <HumanCheck resetKey={resetKey + 1} onPayload={setProof} />
            <button type="submit" disabled={busy} className="press mt-1 h-11 rounded-2xl bg-accent text-sm font-medium text-accent-fg disabled:opacity-40">
              {busy ? ui(lang, "wait") : ui(lang, "savePassword")}
            </button>
            <button type="button" className="press h-10 text-sm text-muted" onClick={() => void sendReset({ preventDefault() {} } as FormEvent)}>
              {ui(lang, "resendCode")}
            </button>
          </form>
        )}
        <button
          type="button"
          className="press h-10 text-sm text-muted"
          onClick={() => {
            setMode("in");
            setStep("ask");
          }}
        >
          {ui(lang, "backToSignIn")}
        </button>
      </div>
    );
  }

  if (google.pending && showGooglePending) {
    return <GoogleEntry status={google} register={mode === "up"} legal={null} onCancel={() => setShowGooglePending(false)} />;
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h2 className="font-serif text-3xl tracking-tight">
          {locked ? ui(lang, "needAccount") : mode === "up" ? ui(lang, "signUp") : ui(lang, "signIn")}
        </h2>
        {locked || mode === "up" ? <p className="mt-2 text-sm text-muted">
          {locked ? ui(lang, "lockedLead") : ui(lang, "authLead")}
        </p> : null}
      </div>
      <form className="flex flex-col gap-2" onSubmit={(event) => void submit(event)}>
        {mode === "up" ? (
          <label className="flex flex-col gap-1 text-xs text-faint">
            {ui(lang, "nameInCircle")}
            <input
              className="field"
              value={name}
              autoComplete="nickname"
              maxLength={40}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
        ) : null}
        <label className="flex flex-col gap-1 text-xs text-faint">
          {ui(lang, "login")}
          <input
            className="field"
            type="email"
            value={email}
            autoComplete="username"
            placeholder="name@mail.com"
            onChange={(event) => setEmail(event.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs text-faint">
          {ui(lang, "password")}
          <SecretInput
            value={password}
            autoComplete={mode === "up" ? "new-password" : "current-password"}
            maxLength={128}
            label={ui(lang, "password")}
            onChange={setPassword}
          />
        </label>
        <HumanCheck resetKey={resetKey} onPayload={setProof} />
        {mode === "up" && documents ? (
          <div className="space-y-2 rounded-xl border border-line p-3 text-xs">
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              <button type="button" className="text-accent underline" onClick={() => setDocumentOpen("privacy")}>{legalCopy.privacy}</button>
              <button type="button" className="text-accent underline" onClick={() => setDocumentOpen("terms")}>{legalCopy.terms}</button>
            </div>
            <label className="flex items-center gap-2">
              <input type="checkbox" className="size-4 accent-current" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} />
              {legalCopy.agree}
            </label>
          </div>
        ) : null}
        {mode === "up" && legalError ? (
          <button type="button" className="text-xs text-accent underline" onClick={() => setLegalRequest((value) => value + 1)}>{legalCopy.retry}</button>
        ) : null}
        <button
          type="submit"
          disabled={busy || !proof || (mode === "up" && (documents === undefined || Boolean(documents && !agreed)))}
          className="press mt-1 h-11 rounded-2xl bg-accent text-sm font-medium text-accent-fg disabled:opacity-40"
        >
          {busy ? ui(lang, "wait") : mode === "up" ? ui(lang, "createAccount") : ui(lang, "enter")}
        </button>
      </form>
      <GoogleEntry
        status={{ ...google, pending: false }}
        register={mode === "up"}
        legal={documents?.id ?? null}
        next={redirectTo ?? (typeof window !== "undefined" ? window.location.pathname + window.location.search + window.location.hash : undefined)}
        disabled={busy || (mode === "up" && (documents === undefined || Boolean(documents && !agreed)))}
        onLegalChanged={() => { setAgreed(false); setDocuments(undefined); setLegalRequest((value) => value + 1); }}
      />
      {documentOpen && documents ? (
        <LegalDialog title={legalCopy[documentOpen]} html={documentOpen === "privacy" ? documents.privacyHtml : documents.termsHtml} date={documents.publishedAt} onClose={() => setDocumentOpen(null)} />
      ) : null}
      <button
        type="button"
        className="press h-10 text-sm text-muted"
        onClick={() => setMode((value) => (value === "up" ? "in" : "up"))}
      >
        {mode === "up" ? ui(lang, "haveAccount") : ui(lang, "noAccount")}
      </button>
      {mode === "in" ? (
        <button
          type="button"
          className="press -mt-2 h-10 text-sm text-muted"
          onClick={() => {
            setStep("ask");
            setMode("reset");
          }}
        >
          {ui(lang, "forgot")}
        </button>
      ) : null}
      {mode === "in" ? <button type="button" className="press -mt-2 h-11 text-sm text-muted" onClick={() => { setMailIn("ask"); setCode(""); }}>{txNow({ ru: "Войти по коду из письма", en: "Sign in with an email code", kk: "Хаттағы кодпен кіру" })}</button> : null}
    </div>
  );
}
