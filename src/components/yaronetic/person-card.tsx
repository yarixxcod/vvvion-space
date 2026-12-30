import { FriendlyErrorText } from "@/components/yaronetic/section-unavailable";
import { openAccountPanel } from "@/lib/account-panel";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "@tanstack/react-router";
import { Gift, PencilLine, Settings, Share2, Shield, X } from "lucide-react";
import { PersonHead, sharePerson } from "@/components/yaronetic/person-head";
import { useCurrentUser } from "@/lib/auth/use-current-user";
import { pushBackLayer } from "@/lib/app-back";
import { readPublicPerson, type PublicPerson } from "@/lib/social/person-card";
import { isNetworkError } from "@/lib/load-error";
import { useLang, useTx } from "@/lib/lang";
import { giftTo } from "@/lib/social/gift-to";
import { localizeKnownUiError } from "@/lib/public-ui-error";
import { ReportDialog } from "@/components/yaronetic/report-dialog";

let opener: ((id: string) => void) | null = null;

export function openPersonCard(userId: string) {
  opener?.(userId);
}

export function PersonCardHost() {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => {
    opener = (next) => setId(next);
    return () => {
      opener = null;
    };
  }, []);
  if (!id) return null;
  return <PersonSheet userId={id} onClose={() => setId(null)} />;
}

function PersonSheet({ userId, onClose }: { userId: string; onClose: () => void }) {
  const me = useCurrentUser();
  const lang = useLang();
  const tx = useTx();
  const [node, setNode] = useState<HTMLElement | null>(null);
  const [person, setPerson] = useState<PublicPerson | null>(null);
  const [error, setError] = useState<{ reason: unknown } | null>(null);
  const [report, setReport] = useState(false);
  const navigate = useNavigate();
  useEffect(() => setNode(document.body), []);
  useEffect(() => pushBackLayer(onClose), [onClose]);
  useEffect(() => {
    let dead = false;
    setPerson(null);
    setError(null);
    void readPublicPerson({ data: { id: userId } })
      .then((row) => {
        if (!dead) setPerson(row);
      })
      .catch((err: unknown) => {
        if (!dead) setError({ reason: err });
      });
    return () => {
      dead = true;
    };
  }, [userId]);

  if (!node) return null;
  const mine = Boolean(me?.id && me.id === userId);
  const gift = () => {
    giftTo(mine ? "" : person?.handle ?? "");
    onClose();
    void navigate({ to: "/", search: (prev) => ({ lang: prev.lang, place: "shop", s: "gifts" }) });
  };
  const round = "press grid size-12 place-items-center rounded-full border border-line bg-elev";
  return createPortal(
    <div className="vv-sheet-scrim fixed inset-0 z-[200] flex items-end justify-center sm:items-center" role="presentation" onClick={onClose}>
      <div
        className="vv-sheet max-h-[92dvh] w-full max-w-md overflow-y-auto px-4 pt-2"
        role="dialog"
        aria-modal="true"
        aria-label={person?.name || tx({ ru: "Профиль", en: "Profile", kk: "Профиль" })}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-line sm:hidden" />
        <div className="flex items-center justify-between">
          <button type="button" aria-label={tx({ ru: "Закрыть профиль", en: "Close profile", kk: "Профильді жабу" })} className={round} onClick={onClose}><X className="size-5" aria-hidden /></button>
          {mine ? <button type="button" aria-label={tx({ ru: "Настройки аккаунта", en: "Account settings", kk: "Аккаунт баптаулары" })} className={round} onClick={() => { onClose(); openAccountPanel("settings"); }}><Settings className="size-5" aria-hidden /></button> : null}
        </div>
        {error ? <p className="py-10 text-center text-sm text-danger"><FriendlyErrorText error={localizeKnownUiError(error.reason, lang) ?? (error.reason instanceof Error && isNetworkError(error.reason) ? error.reason.message : tx({ ru: "Не удалось открыть профиль.", en: "Could not open this profile.", kk: "Профильді ашу мүмкін болмады." }))} /></p> : null}
        {!error && !person ? <p className="py-10 text-center text-sm text-muted">{tx({ ru: "Открываем профиль…", en: "Opening profile…", kk: "Профиль ашылуда…" })}</p> : null}
        {person ? (
          <div className="space-y-4 pb-2">
            <PersonHead person={person} onGift={mine || person.handle ? gift : undefined}>
              {mine ? <>
                <button type="button" className="press" onClick={() => { onClose(); openAccountPanel("profile"); }}><PencilLine aria-hidden />{tx({ ru: "Редактировать", en: "Edit profile", kk: "Профильді өңдеу" })}</button>
                <button type="button" className="press" onClick={() => void sharePerson(person)}><Share2 aria-hidden />{tx({ ru: "Поделиться", en: "Share", kk: "Бөлісу" })}</button>
              </> : person.handle ? <>
                <button type="button" className="press" onClick={gift}><Gift aria-hidden />{tx({ ru: "Подарить", en: "Send a gift", kk: "Сыйлау" })}</button>
                <button type="button" className="press" onClick={() => void sharePerson(person)}><Share2 aria-hidden />{tx({ ru: "Поделиться", en: "Share", kk: "Бөлісу" })}</button>
              </> : null}
            </PersonHead>
            {mine && person.admin ? <button type="button" className="press inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl border border-line px-3 text-sm font-medium" onClick={() => { onClose(); void navigate({ to: "/", search: (prev) => ({ lang: prev.lang, place: "admin" }) }); }}><Shield className="size-4 text-accent" aria-hidden />{tx({ ru: "Админ-панель", en: "Admin panel", kk: "Әкімші панелі" })}</button> : null}
            {mine ? null : <button type="button" className="press min-h-11 w-full rounded-2xl px-3 text-sm text-muted" onClick={() => setReport(true)}>{tx({ ru: "Пожаловаться", en: "Report", kk: "Шағымдану" })}</button>}
          </div>
        ) : null}
        {report ? <ReportDialog targetType="user" targetId={userId} onClose={() => setReport(false)} /> : null}
      </div>
    </div>,
    node,
  );
}
