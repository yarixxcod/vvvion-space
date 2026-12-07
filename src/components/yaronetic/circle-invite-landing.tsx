import { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { useTx } from "@/lib/lang";
import { pushBackLayer } from "@/lib/app-back";
import { acceptCircleGroupInvite } from "@/lib/social/circle-invite";

export function CircleInviteLanding({ canJoin, onJoined }: {
  canJoin: boolean;
  onJoined: (id: string) => void;
}) {
  const tx = useTx();
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    function collect() {
      const match = /^#circle-invite=([A-Za-z0-9_-]{43})$/.exec(window.location.hash);
      if (!match) return;
      setFailed(false);
      setToken(match[1]);
      // The token is never sent in the navigation URL, and can be removed
      // from the browser's current history entry after it has been read.
      window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    }
    collect();
    window.addEventListener("hashchange", collect);
    return () => window.removeEventListener("hashchange", collect);
  }, []);

  useEffect(() => {
    if (token) return pushBackLayer(() => { if (!busy) setToken(null); });
  }, [token, busy]);

  async function accept() {
    if (!token || !canJoin || busy) return;
    setBusy(true);
    try {
      const { id } = await acceptCircleGroupInvite({ data: token });
      setToken(null);
      onJoined(id);
    } catch { setFailed(true); }
    finally { setBusy(false); }
  }

  if (!token) return null;
  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open && !busy) setToken(null); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="vv-sheet-scrim fixed inset-0 z-[130]" />
        <Dialog.Content className="vv-sheet fixed bottom-0 left-1/2 z-[131] w-full max-w-md -translate-x-1/2 space-y-3 p-4 sm:bottom-auto sm:top-1/2 sm:-translate-y-1/2">
          <Dialog.Title className="text-lg font-semibold">
            {tx({ ru: "Приглашение в группу", en: "Group invitation", kk: "Топқа шақыру" })}
          </Dialog.Title>
          <Dialog.Description className="text-sm text-muted">
            {canJoin ? tx({
              ru: "Ссылка персональная. Присоединиться к группе Круга?",
              en: "This link is personal. Join the Circle group?",
              kk: "Бұл жеке сілтеме. Шеңбер тобына қосыласыз ба?",
            }) : tx({
              ru: "Войди в аккаунт, которому отправили приглашение, и открой ссылку ещё раз.",
              en: "Sign in to the invited account, then open the link again.",
              kk: "Шақырылған аккаунтқа кіріп, сілтемені қайта ашыңыз.",
            })}
          </Dialog.Description>
          {failed && <p role="alert" className="text-sm text-danger">{tx({
            ru: "Не удалось принять приглашение. Проверь аккаунт или попроси новую ссылку.",
            en: "Could not accept the invite. Check your account or ask for a new link.",
            kk: "Шақыруды қабылдау мүмкін болмады. Аккаунтты тексеріңіз немесе жаңа сілтеме сұраңыз.",
          })}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <Dialog.Close type="button" disabled={busy} className="press min-h-11 rounded-xl border border-line px-3 text-sm">{tx({ ru: "Закрыть", en: "Close", kk: "Жабу" })}</Dialog.Close>
            {canJoin && <button type="button" disabled={busy} onClick={() => void accept()} className="press min-h-11 rounded-xl bg-accent px-3 text-sm font-semibold text-accent-fg disabled:opacity-50">
              {busy ? tx({ ru: "Подключаем…", en: "Joining…", kk: "Қосылуда…" }) : tx({ ru: "Вступить", en: "Join", kk: "Қосылу" })}
            </button>}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
