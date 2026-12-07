import { localizeKnownUiError } from "@/lib/public-ui-error";
import { readUiLang, useTx } from "@/lib/lang";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { PageLoader } from "@/components/yaronetic/page-loader";
import { HumanCheck } from "@/components/yaronetic/human-check";
import { authClient } from "@/lib/auth/client";
import {
  confirmEmailChangeCode,
  confirmMailCode,
  getMailStatus,
  sendConfirmCode,
  sendEmailChangeCode,
  type MailStatus,
} from "@/lib/mail/codes";

async function refreshSession() {
  await authClient.getSession({ query: { disableCookieCache: true } }).catch(() => undefined);
}

export function MailAccount({
  onStatus,
  onEmail,
}: {
  onStatus: (verified: boolean) => void;
  onEmail: (email: string) => void;
}) {
  const tx = useTx();
  const [status, setStatus] = useState<MailStatus | null>(null);
  const [code, setCode] = useState("");
  const [nextEmail, setNextEmail] = useState("");
  const [password, setPassword] = useState("");
  const [changeCode, setChangeCode] = useState("");
  const [sentChange, setSentChange] = useState(false);
  const [proof, setProof] = useState("");
  const [resetKey, setResetKey] = useState(0);
  const [busy, setBusy] = useState(false);

  const onStatusRef = useRef(onStatus);
  const onEmailRef = useRef(onEmail);
  onStatusRef.current = onStatus;
  onEmailRef.current = onEmail;

  useEffect(() => {
    let live = true;
    void getMailStatus()
      .then((next) => {
        if (!live) return;
        setStatus(next);
        onStatusRef.current(next.verified);
        onEmailRef.current(next.email);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  async function sendConfirm() {
    setBusy(true);
    try {
      await sendConfirmCode();
      toast(tx({ ru: "Код отправлен на почту", en: "Code sent to your email", kk: "Код поштаңызға жіберілді" }));
    } catch (err) {
      toast.error(localizeKnownUiError(err, readUiLang()) ?? tx({ ru: "Не удалось отправить код", en: "Could not send the code", kk: "Кодты жіберу мүмкін болмады" }));
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    setBusy(true);
    try {
      await confirmMailCode({ data: { code } });
      setStatus((current) => (current ? { ...current, verified: true } : current));
      onStatus(true);
      setCode("");
      await refreshSession();
      toast(tx({ ru: "Почта подтверждена", en: "Email verified", kk: "Пошта расталды" }));
    } catch (err) {
      toast.error(localizeKnownUiError(err, readUiLang()) ?? tx({ ru: "Код не подошёл", en: "Invalid code", kk: "Код жарамсыз" }));
    } finally {
      setBusy(false);
    }
  }

  async function sendChange() {
    if (!proof) {
      toast.error(tx({ ru: "Подтвердите, что вы не робот.", en: "Confirm you are not a robot.", kk: "Робот емес екеніңізді растаңыз." }));
      return;
    }
    setBusy(true);
    try {
      await sendEmailChangeCode({ data: { email: nextEmail, password, proof } });
      setSentChange(true);
      setProof("");
      setResetKey((value) => value + 1);
      toast(tx({ ru: "Код отправлен на новую почту", en: "Code sent to the new address", kk: "Код жаңа поштаға жіберілді" }));
    } catch (err) {
      setProof("");
      setResetKey((value) => value + 1);
      toast.error(localizeKnownUiError(err, readUiLang()) ?? tx({ ru: "Не удалось отправить код", en: "Could not send the code", kk: "Кодты жіберу мүмкін болмады" }));
    } finally {
      setBusy(false);
    }
  }

  async function confirmChange() {
    setBusy(true);
    try {
      const next = await confirmEmailChangeCode({ data: { code: changeCode } });
      setStatus(next);
      onStatus(true);
      onEmail(next.email);
      setNextEmail("");
      setPassword("");
      setChangeCode("");
      setSentChange(false);
      await refreshSession();
      toast(tx({ ru: "Почта изменена", en: "Email updated", kk: "Пошта өзгертілді" }));
    } catch (err) {
      toast.error(localizeKnownUiError(err, readUiLang()) ?? tx({ ru: "Код не подошёл", en: "Invalid code", kk: "Код жарамсыз" }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-4 space-y-3 rounded-3xl border border-line bg-elev p-4">
      <p className="text-sm font-medium">{tx({ ru: "Почта", en: "Email", kk: "Электрондық пошта" })}</p>
      {status === null ? <PageLoader compact /> : null}
      {status && !status.verified ? (
        <div className="rounded-2xl border border-danger/40 bg-danger/10 p-3">
          <p className="text-sm leading-relaxed">
            {tx({ ru: "Почта не подтверждена. Пока адрес не подтверждён, пароль сменить нельзя, а подписку VVVION PREMIUM не купить.", en: "Verify your email before changing your password or buying VVVion Premium.", kk: "Құпиясөзді өзгерту немесе VVVion Premium сатып алу үшін поштаңызды растаңыз." })}
          </p>
          <button type="button" disabled={busy} className="press mt-3 h-10 rounded-xl bg-accent px-3 text-sm font-medium text-accent-fg disabled:opacity-40" onClick={() => void sendConfirm()}>
            {tx({ ru: "Выслать код", en: "Send code", kk: "Кодты жіберу" })}
          </button>
          <label className="mt-3 block text-xs text-faint">
            {tx({ ru: "Код из письма", en: "Code from the email", kk: "Хаттағы код" })}
            <input className="field mt-1 font-mono tracking-[0.2em]" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(event) => setCode(event.target.value)} />
          </label>
          <button type="button" disabled={busy || code.trim().length < 6} className="press mt-2 h-10 w-full rounded-xl border border-line text-sm disabled:opacity-40" onClick={() => void confirm()}>
            {tx({ ru: "Подтвердить почту", en: "Verify email", kk: "Поштаны растау" })}
          </button>
        </div>
      ) : null}
      {status?.verified ? <p className="text-xs text-faint">{tx({ ru: "Адрес подтверждён. Сменить его можно кодом на новую почту.", en: "Your address is verified. A code sent to your new email lets you change it.", kk: "Мекенжай расталды. Оны жаңа поштаға жіберілген кодпен өзгертуге болады." })}</p> : null}
      <label className="block text-xs text-faint">
        {tx({ ru: "Новая почта", en: "New email address", kk: "Жаңа пошта мекенжайы" })}
        <input className="field mt-1" type="email" autoComplete="email" value={nextEmail} placeholder="name@mail.com" onChange={(event) => setNextEmail(event.target.value)} />
      </label>
      <label className="block text-xs text-faint">
        {tx({ ru: "Текущий пароль", en: "Current password", kk: "Ағымдағы құпиясөз" })}
        <input className="field mt-1" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} />
      </label>
      <HumanCheck resetKey={resetKey} onPayload={setProof} />
      <button type="button" disabled={busy} className="press h-10 w-full rounded-xl border border-line text-sm disabled:opacity-40" onClick={() => void sendChange()}>
        {tx({ ru: "Выслать код на новую почту", en: "Send code to new email", kk: "Кодты жаңа поштаға жіберу" })}
      </button>
      {sentChange ? (
        <>
          <label className="block text-xs text-faint">
            {tx({ ru: "Код с новой почты", en: "Code from the new address", kk: "Жаңа поштадағы код" })}
            <input className="field mt-1 font-mono tracking-[0.2em]" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={changeCode} onChange={(event) => setChangeCode(event.target.value)} />
          </label>
          <button type="button" disabled={busy || changeCode.trim().length < 6} className="press h-10 w-full rounded-xl bg-accent text-sm font-medium text-accent-fg disabled:opacity-40" onClick={() => void confirmChange()}>
            {tx({ ru: "Сменить почту", en: "Change email", kk: "Поштаны өзгерту" })}
          </button>
        </>
      ) : null}
    </section>
  );
}
