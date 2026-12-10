import { useState, type FormEvent } from "react";
import { GOOGLE_AUTH_PATH, GOOGLE_MAIL_CODE } from "@/lib/auth/google-oidc-policy";
import { safeAppPath } from "@/lib/auth/safe-path";
import type { GoogleStatus } from "@/lib/auth/use-google-oidc";
import { useTx } from "@/lib/lang";

async function action<T>(path: string, body: object): Promise<T> {
  const response = await fetch(GOOGLE_AUTH_PATH + "/" + path, {
    method: "POST", credentials: "same-origin", cache: "no-store",
    headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(typeof data.message === "string" ? data.message : "GOOGLE_FAILED");
  return data as T;
}

function GoogleMark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 48 48" className="size-[19px] shrink-0">
      <path fill="#4285F4" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11a9.4 9.4 0 0 1-4.1 6.2v5h6.7c3.9-3.6 6-8.9 6-14.9Z" />
      <path fill="#34A853" d="M24 44c5.5 0 10.1-1.8 13.6-4.6l-6.7-5a12.2 12.2 0 0 1-18.3-6.4H5.7v5.2A20 20 0 0 0 24 44Z" />
      <path fill="#FBBC05" d="M12.6 28a12 12 0 0 1 0-8v-5.2H5.7a20 20 0 0 0 0 18.4l6.9-5.2Z" />
      <path fill="#EA4335" d="M24 12c2.9 0 5.5 1 7.6 3l5.7-5.6A19 19 0 0 0 24 4 20 20 0 0 0 5.7 14.8l6.9 5.2A12.2 12.2 0 0 1 24 12Z" />
    </svg>
  );
}

export function GoogleEntry({ status, register, legal, next, disabled, onLegalChanged, onCancel }: {
  status: GoogleStatus; register: boolean; legal: string | null; next?: string; disabled?: boolean;
  onLegalChanged?: () => void; onCancel?: () => void;
}) {
  const tx = useTx();
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [sent, setSent] = useState(status.sent);
  const [cancelled, setCancelled] = useState(false);
  const [message] = useState(() => typeof window === "undefined" ? "" : new URLSearchParams(window.location.search).get("google") ?? "");
  if (!status.available) return null;

  function explain(err: unknown) {
    const reason = err instanceof Error ? err.message : "";
    if (reason === "LEGAL_VERSION_REQUIRED") {
      onLegalChanged?.();
      return tx({ ru: "Правила обновились. Сначала ознакомьтесь с новой редакцией.", en: "The terms changed. Review the new version first.", kk: "Ережелер жаңарды. Жаңа нұсқаны оқыңыз." });
    }
    if (reason === "GOOGLE_INVALID_CODE") return tx({ ru: "Код неверен или истёк. После пяти попыток начните заново.", en: "The code is wrong or expired. Start again after five attempts.", kk: "Код қате не ескірген. Бес әрекеттен кейін қайта бастаңыз." });
    if (reason === "GOOGLE_MAIL_LIMIT") return tx({ ru: "Подождите перед повторной отправкой и проверьте папку «Спам».", en: "Wait before resending and check your spam folder.", kk: "Қайта жібермес бұрын күтіп, спам қалтасын тексеріңіз." });
    if (reason === "GOOGLE_MAIL_FAILED") return tx({ ru: "Письмо не ушло. Попробуйте отправить код ещё раз.", en: "Email could not be delivered. Try resending the code.", kk: "Хат жіберілмеді. Кодты қайта жіберіп көріңіз." });
    if (reason === "GOOGLE_ACCOUNT_CONFLICT") return tx({ ru: "Не удалось привязать Google. Войдите привычным способом или восстановите доступ по почте.", en: "Could not link Google. Use your usual sign-in method or recover access by email.", kk: "Google тіркелмеді. Әдеттегі тәсілмен кіріңіз немесе пошта арқылы қолжетімділікті қалпына келтіріңіз." });
    return tx({ ru: "Не удалось продолжить вход через Google. Попробуйте снова.", en: "Could not continue with Google. Try again.", kk: "Google арқылы кіру жалғаспады. Қайта көріңіз." });
  }

  async function run(task: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try { await task(); } catch (err) { setError(explain(err)); } finally { setBusy(false); }
  }

  async function start() {
    if (disabled) return;
    await run(async () => {
      const { url } = await action<{ url: string }>("start", { register, legal, next: safeAppPath(next) });
      const target = new URL(url);
      if (target.origin !== "https://accounts.google.com" || target.pathname !== "/o/oauth2/v2/auth") throw new Error();
      try { sessionStorage.removeItem("grok-auth.bearer-token"); } catch { /* optional preview storage */ }
      window.location.assign(target.href);
    });
  }

  function verify(event: FormEvent) {
    event.preventDefault();
    if (!GOOGLE_MAIL_CODE.test(code)) return;
    void run(async () => {
      const { next: destination } = await action<{ next: string }>("verify", { code });
      window.location.assign(safeAppPath(destination));
    });
  }

  if (status.pending && !cancelled) return (
    <form className="flex flex-col gap-3" onSubmit={verify}>
      <h2 className="font-serif text-3xl tracking-tight">{tx({ ru: "Подтвердите почту", en: "Verify your email", kk: "Поштаңызды растаңыз" })}</h2>
      <p className="text-sm text-muted">
        {sent || status.sent
          ? tx({ ru: "Мы отправили шестизначный код на адрес вашего Google-аккаунта.", en: "We sent a six-digit code to your Google account email.", kk: "Google аккаунтыңыздың поштасына алты таңбалы код жібердік." })
          : tx({ ru: "Код ещё не отправлен. Запросите его кнопкой ниже.", en: "The code was not sent. Request it below.", kk: "Код жіберілмеді. Төмендегі түймемен сұраңыз." })}
      </p>
      <label className="flex flex-col gap-1 text-xs text-faint">
        {tx({ ru: "Код из письма", en: "Code from your email", kk: "Хаттағы код" })}
        <input className="field min-h-11 text-center font-mono tracking-[0.3em]" autoComplete="one-time-code" inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} />
      </label>
      <button className="press min-h-11 rounded-2xl bg-accent px-4 text-sm text-accent-fg disabled:opacity-40" type="submit" disabled={busy || !GOOGLE_MAIL_CODE.test(code)}>
        {tx({ ru: "Подтвердить и продолжить", en: "Verify and continue", kk: "Растау және жалғастыру" })}
      </button>
      <button type="button" disabled={busy} className="press min-h-11 text-sm text-muted" onClick={() => void run(async () => { await action("resend", {}); setSent(true); })}>
        {tx({ ru: "Отправить код", en: "Send a code", kk: "Кодты жіберу" })}
      </button>
      <button type="button" disabled={busy} className="press min-h-11 text-sm text-muted" onClick={() => { setCancelled(true); onCancel?.(); }}>
        {tx({ ru: "Другой способ входа", en: "Use another sign-in method", kk: "Басқа кіру тәсілі" })}
      </button>
      {error && <p role="alert" className="text-sm text-muted">{error}</p>}
    </form>
  );

  const notice = message === "signup"
    ? tx({ ru: "Для нового аккаунта выберите регистрацию через Google.", en: "To create an account, choose Sign up with Google.", kk: "Жаңа аккаунт үшін Google арқылы тіркелуді таңдаңыз." })
    : message === "pilot"
      ? tx({ ru: "Вход через Google пока открыт только тестировщикам.", en: "Google sign-in is currently open to testers only.", kk: "Google арқылы кіру әзірге тек тестілеушілерге ашық." })
      : ["failed", "restart", "unavailable"].includes(message)
      ? tx({ ru: "Не удалось войти через Google. Попробуйте ещё раз.", en: "Google sign-in did not complete. Try again.", kk: "Google арқылы кіру аяқталмады. Қайта көріңіз." }) : "";
  return (
    <div className="flex flex-col gap-2">
      <button type="button" disabled={disabled || busy} onClick={() => void start()} className="press inline-flex min-h-11 items-center justify-center gap-3 rounded-2xl border border-line-strong bg-elev px-4 text-sm font-medium disabled:opacity-40">
        <GoogleMark />
        {register ? tx({ ru: "Зарегистрироваться через Google", en: "Sign up with Google", kk: "Google арқылы тіркелу" }) : tx({ ru: "Войти через Google", en: "Sign in with Google", kk: "Google арқылы кіру" })}
      </button>
      {(error || notice) && <p role="alert" className="text-sm text-muted">{error || notice}</p>}
    </div>
  );
}
