import { useEffect, useState } from "react";
import { Bell, X } from "lucide-react";
import { toast } from "sonner";
import { enablePush, PushError, pushSettings, pushSupported, renewPush } from "@/lib/browser-push";
import { useTx } from "@/lib/lang";
import { pushProblemText } from "./push-problem";

const LATER = "vvvion.push.later";
const PAUSE = 30 * 86_400_000;

function postponed() {
  try { return Date.now() - Number(localStorage.getItem(LATER) || 0) < PAUSE; } catch { return true; }
}

/** Offers notifications after a finished reply. Browsers show their own question only after a tap. */
export function PushPrompt({ userId, ready }: { userId: string; ready: boolean }) {
  const tx = useTx();
  const [key, setKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!pushSupported() || Notification.permission === "denied") return;
    let cancelled = false;
    void pushSettings().then(async ({ publicKey }) => {
      if (cancelled || !publicKey) return;
      if (Notification.permission === "granted") return renewPush(publicKey, userId);
      if (!postponed()) setKey(publicKey);
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [userId]);
  if (!key || !ready) return null;
  function later() {
    try { localStorage.setItem(LATER, String(Date.now())); } catch { /* private mode */ }
    setKey(null);
  }
  return (
    <div className="mb-2 flex min-h-11 items-center gap-2 rounded-2xl border border-line bg-elev pl-3 pr-1 text-xs text-muted" data-push-prompt>
      <Bell className="size-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1 py-2">{tx({ ru: "Сообщить, когда ИИ ответит?", en: "Notify you when the AI replies?", kk: "ЖИ жауап бергенде хабарлау керек пе?" })}</span>
      <button type="button" disabled={busy} className="press min-h-11 shrink-0 rounded-xl px-3 font-semibold text-accent hover:bg-subtle disabled:opacity-50" onClick={() => {
        setBusy(true);
        void enablePush(key, userId)
          .then(() => toast(tx({ ru: "Уведомления включены", en: "Notifications are on", kk: "Хабарламалар қосылды" })))
          .catch((error: unknown) => {
            const problem = error instanceof PushError ? error.problem : "service";
            if (problem !== "denied") toast.error(tx(pushProblemText(problem)));
          })
          .finally(later);
      }}>{tx({ ru: "Включить", en: "Turn on", kk: "Қосу" })}</button>
      <button type="button" className="press grid size-11 shrink-0 place-items-center rounded-xl hover:bg-subtle" onClick={later}
        aria-label={tx({ ru: "Не сейчас", en: "Not now", kk: "Қазір емес" })}><X className="size-4" aria-hidden="true" /></button>
    </div>
  );
}
