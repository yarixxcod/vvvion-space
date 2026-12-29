import { FriendlyErrorText } from "@/components/yaronetic/section-unavailable";
import { openAccountPanel } from "@/lib/account-panel";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "@tanstack/react-router";
import { Heart, Shield } from "lucide-react";
import { BackButton } from "@/components/yaronetic/back-button";
import { CatalogArt } from "@/components/yaronetic/catalog-art";
import { PersonFace } from "@/components/yaronetic/person-face";
import { useCurrentUser } from "@/lib/auth/use-current-user";
import { pushBackLayer } from "@/lib/app-back";
import { readPublicPerson, type PublicPerson } from "@/lib/social/person-card";
import { isNetworkError } from "@/lib/load-error";
import { useLang, useTx } from "@/lib/lang";
import { formatProfileDate } from "@/lib/ui-format";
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
  const place = [person?.city, person?.country].filter(Boolean).join(", ");
  const born = person?.birthDate ? formatProfileDate(person.birthDate, lang) : "";
  const mine = Boolean(me?.id && me.id === userId);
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
          <BackButton onClick={onClose} label={tx({ ru: "Назад", en: "Back", kk: "Артқа" })} />
          <p className="flex-1 text-center text-xs tracking-wide text-faint uppercase">{tx({ ru: "Профиль", en: "Profile", kk: "Профиль" })}</p>
          <button type="button" aria-label={tx({ ru: "Закрыть профиль", en: "Close profile", kk: "Профильді жабу" })} className="press hidden min-h-10 rounded-xl px-3 text-xs md:block" onClick={onClose}>{tx({ ru: "Закрыть", en: "Close", kk: "Жабу" })}</button>
          {mine ? <button type="button" aria-label={tx({ ru: "Настройки аккаунта", en: "Account settings", kk: "Аккаунт баптаулары" })} className="press size-11 rounded-xl border border-line text-xl" onClick={() => { onClose(); openAccountPanel("settings"); }}>⋯</button> : <button type="button" aria-label={tx({ ru: "Закрыть профиль", en: "Close profile", kk: "Профильді жабу" })} className="press size-11 rounded-xl border border-line" onClick={onClose}>×</button>}
        </div>
        {error ? <p className="py-10 text-center text-sm text-danger"><FriendlyErrorText error={localizeKnownUiError(error.reason, lang) ?? (error.reason instanceof Error && isNetworkError(error.reason) ? error.reason.message : tx({ ru: "Не удалось открыть профиль.", en: "Could not open this profile.", kk: "Профильді ашу мүмкін болмады." }))} /></p> : null}
        {!error && !person ? <p className="py-10 text-center text-sm text-muted">{tx({ ru: "Открываем профиль…", en: "Opening profile…", kk: "Профиль ашылуда…" })}</p> : null}
        {person ? (
          <div className="pb-2">
            <div className="flex flex-col items-center pt-2 text-center">
              <PersonFace name={person.name} image={person.image} userId={person.id} size={112} pressable={false} />
              <h2 className="mt-3 font-serif text-3xl tracking-tight">{person.name}</h2>
              {person.handle ? <p className="mt-1 text-sm text-muted">@{person.handle}</p> : null}
              <div className="mt-2 flex flex-wrap justify-center gap-1.5">
                {person.admin ? <span className="rounded-full border border-line bg-subtle px-2.5 py-1 text-xs">{tx({ ru: "Администратор", en: "Administrator", kk: "Әкімші" })}</span> : null}
                {person.premium ? <span className="rounded-full border border-line bg-subtle px-2.5 py-1 text-xs">Premium</span> : null}
                {person.care >= 7 ? <span className="inline-flex items-center gap-1 rounded-full border border-line bg-subtle px-2.5 py-1 text-xs"><Heart size={12} fill="currentColor" className="text-accent" aria-hidden="true" />{person.care >= 30 ? tx({ ru: "Лучший друг виона", en: "Vion's best friend", kk: "Вионның ең жақсы досы" }) : tx({ ru: "Заботливый друг", en: "Caring friend", kk: "Қамқор дос" })}</span> : null}
              </div>
              {place || born ? (
                <p className="mt-3 text-sm text-muted">
                  {place}
                  {place && born ? " · " : ""}
                  {born ? `${tx({ ru: "День рождения", en: "Birthday", kk: "Туған күні" })} · ${born}` : ""}
                </p>
              ) : (
                <p className="mt-3 text-sm text-faint">{tx({ ru: "О себе пока ничего не написано", en: "Nothing shared yet", kk: "Өзі туралы ақпарат әлі жоқ" })}</p>
              )}
              <p className="mt-1 text-xs text-faint">{tx({ ru: "В VVVion с", en: "On VVVion since", kk: "VVVion-ға қосылған күні:" })} {formatProfileDate(person.joinedAt.slice(0, 10), lang)}</p>
            </div>
            {mine && person.admin ? <button type="button" className="press mt-5 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-line px-3 text-sm font-medium" onClick={() => { onClose(); void navigate({ to: "/", search: (prev) => ({ lang: prev.lang, place: "admin" }) }); }}><Shield className="size-4 text-accent" aria-hidden />{tx({ ru: "Админ-панель", en: "Admin panel", kk: "Әкімші панелі" })}</button> : null}
            {mine ? <div className="mt-5 grid grid-cols-2 gap-2"><button type="button" className="press min-h-11 rounded-xl bg-accent px-3 text-sm font-medium text-accent-fg" onClick={() => { onClose(); openAccountPanel("profile"); }}>{tx({ ru: "Редактировать", en: "Edit profile", kk: "Профильді өңдеу" })}</button><button type="button" className="press min-h-11 rounded-xl border border-line px-3 text-sm" onClick={() => { onClose(); openAccountPanel("settings"); }}>{tx({ ru: "Настройки", en: "Settings", kk: "Баптаулар" })}</button></div> : <button type="button" className="press mt-5 min-h-11 w-full rounded-xl border border-line px-3 text-sm" onClick={() => setReport(true)}>{tx({ ru: "Пожаловаться", en: "Report", kk: "Шағымдану" })}</button>}
            <section className="mt-5">
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="font-serif text-xl">{tx({ ru: "Подарки", en: "Gifts", kk: "Сыйлықтар" })}</h3>
                <span className="text-xs text-muted">{person.gifts.reduce((sum, gift) => sum + gift.count, 0)}</span>
              </div>
              {person.gifts.length === 0 ? (
                <p className="mt-3 rounded-2xl border border-dashed border-line px-3 py-6 text-center text-sm text-faint">{tx({ ru: "Подарков пока нет", en: "No gifts yet", kk: "Сыйлықтар әлі жоқ" })}</p>
              ) : (
                <ul className="mt-3 flex gap-2 overflow-x-auto pb-1">
                  {person.gifts.map((gift) => (
                    <li key={gift.sku} className="w-28 shrink-0 rounded-2xl border border-line bg-bg p-2 text-center">
                      <CatalogArt kind="gifts" id={gift.sku.replace(/^gift:/, "")} className="aspect-square w-full rounded-xl" sizes="96px" />
                      <p className="mt-2 truncate text-xs font-medium">{gift.title}</p>
                      {gift.count > 1 ? <p className="text-[11px] text-muted">×{gift.count}</p> : null}
                    </li>
                  ))}
                </ul>
              )}
              {mine ? <p className="mt-2 text-xs text-faint">{tx({ ru: "Управление подарками и продажа — в разделе «Редактировать».", en: "Manage and sell gifts from Edit profile.", kk: "Сыйлықтарды «Профильді өңдеу» бөлімінде басқаруға және сатуға болады." })}</p> : null}
            </section>
          </div>
        ) : null}
        {report ? <ReportDialog targetType="user" targetId={userId} onClose={() => setReport(false)} /> : null}
      </div>
    </div>,
    node,
  );
}
