import { useLang, useTx } from "@/lib/lang";
import { localizeKnownUiError } from "@/lib/public-ui-error";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { pushBackLayer } from "@/lib/app-back";
import { confirmMailCode, sendConfirmCode } from "@/lib/mail/codes";

export function VerifyMailButton({ onVerified, label }: { onVerified?: () => void; label?: string }) {
  const tx = useTx();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="press min-h-11 rounded-xl border border-line-strong bg-transparent px-3 text-sm" onClick={() => setOpen(true)}>
        {label ?? tx({ ru: "Подтвердить почту", en: "Verify email", kk: "Поштаны растау" })}
      </button>
      {open ? (
        <VerifyMailSheet
          onClose={() => setOpen(false)}
          onVerified={() => {
            setOpen(false);
            onVerified?.();
          }}
        />
      ) : null}
    </>
  );
}

export function VerifyMailSheet({ onClose, onVerified }: { onClose: () => void; onVerified: () => void }) {
  const tx = useTx();
  const lang = useLang();
  const [node, setNode] = useState<HTMLElement | null>(null);
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => setNode(document.body), []);
  useEffect(() => pushBackLayer(() => closeRef.current()), []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  async function send() {
    if (busy) return;
    setBusy(true);
    try {
      await sendConfirmCode();
      setSent(true);
      toast(tx({ ru: "Код отправлен на почту", en: "Code sent to your email", kk: "Код поштаңызға жіберілді" }));
    } catch (err) {
      toast.error(localizeKnownUiError(err, lang) ?? tx({ ru: "Не удалось отправить код", en: "Could not send the code", kk: "Кодты жіберу мүмкін болмады" }));
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    if (busy || code.trim().length < 4) return;
    setBusy(true);
    try {
      await confirmMailCode({ data: { code: code.trim() } });
      toast(tx({ ru: "Почта подтверждена", en: "Email verified", kk: "Пошта расталды" }));
      onVerified();
    } catch (err) {
      toast.error(localizeKnownUiError(err, lang) ?? tx({ ru: "Код не подошёл", en: "Invalid code", kk: "Код жарамсыз" }));
    } finally {
      setBusy(false);
    }
  }

  if (!node) return null;
  return createPortal(
    <div className="vv-sheet-scrim fixed inset-0 z-[80] flex items-end sm:items-center sm:justify-center" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="verify-mail-title"
        className="vv-sheet w-full px-4 pt-4 sm:max-w-md"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id="verify-mail-title" className="font-serif text-2xl tracking-tight">{tx({ ru: "Подтвердить почту", en: "Verify email", kk: "Поштаны растау" })}</h2>
        <p className="mt-2 text-sm text-muted">{tx({ ru: "Без подтверждённой почты подписку и пополнение не открыть. Цена товара при этом видна.", en: "Verify your email before subscribing or topping up. You can still see prices.", kk: "Жазылу немесе балансты толтыру үшін поштаңызды растаңыз. Бағаларды көре аласыз." })}</p>
        <div className="mt-4 flex flex-col gap-2">
          <button type="button" disabled={busy} className="press min-h-11 rounded-2xl bg-accent text-sm font-medium text-accent-fg disabled:opacity-40" onClick={() => void send()}>
            {sent ? tx({ ru: "Отправить код ещё раз", en: "Resend code", kk: "Кодты қайта жіберу" }) : tx({ ru: "Отправить код", en: "Send code", kk: "Кодты жіберу" })}
          </button>
          <label className="text-xs text-faint" htmlFor="verify-mail-code">{tx({ ru: "Код из письма", en: "Code from the email", kk: "Хаттағы код" })}</label>
          <input
            id="verify-mail-code"
            inputMode="numeric"
            autoComplete="one-time-code"
            value={code}
            onChange={(event) => setCode(event.target.value)}
            className="min-h-11 rounded-2xl border border-line bg-bg px-3 text-base"
          />
          <button type="button" disabled={busy || code.trim().length < 4} className="press min-h-11 rounded-2xl border border-line-strong text-sm disabled:opacity-40" onClick={() => void confirm()}>
            {tx({ ru: "Подтвердить", en: "Verify", kk: "Растау" })}
          </button>
          <button type="button" className="press min-h-11 rounded-2xl text-sm text-muted" onClick={onClose}>
            {tx({ ru: "Закрыть", en: "Close", kk: "Жабу" })}
          </button>
        </div>
      </div>
    </div>,
    node,
  );
}
