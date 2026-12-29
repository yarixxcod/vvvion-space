import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Copy, Link2, MessagesSquare, X } from "lucide-react";
import { toast } from "sonner";
import { pushBackLayer } from "@/lib/app-back";
import { getBank, REFERRAL, type BankSnapshot } from "@/lib/social/bank";
import { useTx } from "@/lib/lang";
import { PageLoader } from "./page-loader";
import { PersonFace } from "./person-face";
import { PromoEntry } from "./promo-entry";

/** The invitation at the end of the chats: the only place for the code of a person, the link and those who came by it. */
export function InviteFriends() {
  const tx = useTx();
  const [open, setOpen] = useState(false);
  return (
    <div className="ms-invite">
      <MessagesSquare aria-hidden />
      <strong>{tx({ ru: "Пригласите друзей в VVVion", en: "Invite friends to VVVion", kk: "Достарды VVVion-ға шақырыңыз" })}</strong>
      <p>{tx({ ru: `Общайтесь без ограничений по @нику. За каждого нового друга ${REFERRAL} вублей.`, en: `Talk freely by @handle. ${REFERRAL} Vubli for every new friend.`, kk: `@лақап атымен шектеусіз сөйлесіңіз. Әр жаңа досқа ${REFERRAL} вубль.` })}</p>
      <button type="button" className="press" onClick={() => setOpen(true)}><Link2 aria-hidden />{tx({ ru: "Пригласить", en: "Invite", kk: "Шақыру" })}</button>
      {open ? <InviteSheet onClose={() => setOpen(false)} /> : null}
    </div>
  );
}

function InviteSheet({ onClose }: { onClose: () => void }) {
  const tx = useTx();
  const [bank, setBank] = useState<BankSnapshot | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => { void getBank({ data: { days: 5 } }).then(setBank, () => setFailed(true)); }, []);
  useEffect(() => pushBackLayer(onClose), [onClose]);
  useEffect(() => {
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);
  const link = bank ? `${window.location.origin}/r/${bank.referralCode}` : "";
  async function copy(text: string, said: string) {
    try { await navigator.clipboard.writeText(text); toast(said); }
    catch { toast.error(tx({ ru: "Не удалось скопировать", en: "Could not copy", kk: "Көшіру мүмкін болмады" })); }
  }
  async function share() {
    try { if (typeof navigator.share === "function") { await navigator.share({ title: "VVVion", url: link }); return; } }
    catch (error) { if (error instanceof DOMException && error.name === "AbortError") return; }
    await copy(link, tx({ ru: "Ссылка скопирована", en: "Link copied", kk: "Сілтеме көшірілді" }));
  }
  return createPortal(
    <div className="vv-sheet-scrim fixed inset-0 z-[80] flex items-end sm:items-center sm:justify-center" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={tx({ ru: "Приглашения", en: "Invitations", kk: "Шақырулар" })} className="vv-sheet max-h-[92dvh] w-full space-y-4 overflow-y-auto px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:max-w-md" onClick={(event) => event.stopPropagation()}>
        <header className="flex items-center justify-between gap-3">
          <h2 className="text-xl font-semibold">{tx({ ru: "Приглашения", en: "Invitations", kk: "Шақырулар" })}</h2>
          <button type="button" className="press grid size-11 place-items-center rounded-full bg-subtle" aria-label={tx({ ru: "Закрыть", en: "Close", kk: "Жабу" })} onClick={onClose}><X className="size-4" /></button>
        </header>
        {failed ? <p role="alert" className="text-sm text-danger">{tx({ ru: "Код не загрузился. Откройте окно ещё раз.", en: "The code did not load. Open this again.", kk: "Код жүктелмеді. Терезені қайта ашыңыз." })}</p> : !bank ? <PageLoader compact /> : <>
          <section className="rounded-3xl border border-line bg-elev p-4">
            <p className="text-sm text-muted">{tx({ ru: "Ваш код", en: "Your code", kk: "Сіздің кодыңыз" })}</p>
            <div className="mt-1 flex items-center justify-between gap-3">
              <b className="font-mono text-2xl tracking-wide">{bank.referralCode}</b>
              <button type="button" className="press grid size-11 place-items-center rounded-2xl border border-line" aria-label={tx({ ru: "Скопировать код", en: "Copy the code", kk: "Кодты көшіру" })} onClick={() => void copy(bank.referralCode, tx({ ru: "Код скопирован", en: "Code copied", kk: "Код көшірілді" }))}><Copy className="size-4" /></button>
            </div>
            <button type="button" className="press mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl bg-accent text-sm font-medium text-accent-fg" onClick={() => void share()}><Link2 className="size-4" aria-hidden />{tx({ ru: "Поделиться ссылкой", en: "Share the link", kk: "Сілтемемен бөлісу" })}</button>
            <p className="mt-3 text-xs leading-relaxed text-muted">{tx({ ru: `${REFERRAL} вублей вам за каждого нового участника, до трёх наград в сутки.`, en: `${REFERRAL} Vubli for every new member, up to three rewards a day.`, kk: `Әр жаңа қатысушы үшін ${REFERRAL} вубль, тәулігіне үш сыйақыға дейін.` })}</p>
          </section>
          <PromoEntry />
          <section>
            <h3 className="text-sm font-medium">{tx({ ru: "Пришли по приглашению", en: "Came by your invitation", kk: "Шақыру бойынша келгендер" })}{bank.invited.length ? ` (${bank.invited.length})` : ""}</h3>
            {bank.invited.length ? <ul className="mt-2">{bank.invited.map((person) => <li key={person.id} className="flex items-center gap-3 border-t border-line py-2 first:border-t-0"><PersonFace name={person.name} image={person.image} size={32} userId={person.id} /><span className="min-w-0 flex-1 truncate text-sm">{person.name}</span></li>)}</ul>
              : <p className="mt-1 text-sm text-muted">{tx({ ru: "Пока никого. Друг открывает ссылку и создаёт аккаунт.", en: "Nobody yet. A friend opens the link and creates an account.", kk: "Әзірге ешкім жоқ. Досыңыз сілтемені ашып, аккаунт жасайды." })}</p>}
          </section>
        </>}
      </div>
    </div>, document.body);
}
