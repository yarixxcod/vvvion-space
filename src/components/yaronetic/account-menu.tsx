import "./account-settings.css";
import { localizeKnownUiError } from "@/lib/public-ui-error";
import { createPortal } from "react-dom";
import { openPersonCard } from "@/components/yaronetic/person-card";
import { type AccountPanel } from "@/lib/account-panel";
import { pushBackLayer } from "@/lib/app-back";
import { ServiceStatus } from "@/components/yaronetic/service-status";
import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { ChevronRight, Globe2, Headphones, Moon, SlidersHorizontal, Sun, Check, Copy, Eye, EyeOff, Info, LogOut, Send, UserRound, Volume2, VolumeX, X, type LucideIcon } from "lucide-react";
import { BackButton } from "@/components/yaronetic/back-button";
import { toast } from "sonner";
import { authClient, rememberBearer, signOut } from "@/lib/auth/client";
import { hasGateSessionMarker } from "@/lib/auth/gate-session-marker";
import { useCurrentUser } from "@/lib/auth/use-current-user";
import { clearAvatar, saveAvatar } from "@/lib/social/profile";
import { PersonFace, refreshFaceMarks } from "@/components/yaronetic/person-face";
import { PageLoader } from "@/components/yaronetic/page-loader";
import { MailAccount } from "@/components/yaronetic/mail-account";
import { HumanCheck } from "@/components/yaronetic/human-check";
import { forgetLocalChats } from "@/lib/ai/db";
import { changeAccountPassword } from "@/lib/mail/codes";
import { listOwnSessions, revokeEverySession, revokeOwnSession, type OwnSession } from "@/lib/auth/sessions";
import { getPremium, type PremiumState } from "@/lib/social/premium";
import { getBank } from "@/lib/social/bank";
import { PurchaseSheet } from "@/components/yaronetic/purchase-sheet";
import { TopupSheet } from "@/components/yaronetic/topup-sheet";
import { VerifyMailButton } from "@/components/yaronetic/verify-mail";
import { fmtRubApprox, fmtVub } from "@/lib/pay/format";
import { AboutSheet } from "@/components/yaronetic/about-pages";
import { ui } from "@/lib/i18n";
import { uiLocale } from "@/lib/ui-format";
import { LangSwitch, readUiLang, txNow, useLang, useTx } from "@/lib/lang";
import { useReleaseFlag } from "@/lib/release";
import { HandleCard } from "@/components/yaronetic/handle-card";
import { getProfileFacts, saveProfileFacts } from "@/lib/social/profile-facts";
import { PlaceFields } from "@/components/yaronetic/places";
import { playSound, setSoundPack, setSoundsEnabled, soundPack, soundsEnabled, type SoundPack } from "@/lib/sounds";
import { haptic } from "@/lib/haptic";
import { getTelegramLink, startTelegramLink, stopTelegramLink, type TelegramLinkState } from "@/lib/social/telegram";
import { localizeAchievement } from "@/lib/social/achievement-copy";
import { getAchievements, type AchievementItem } from "@/lib/social/achievements";
import { PushSettingsCard } from "@/components/yaronetic/push-settings";
import { GiftCollectionCard } from "@/components/yaronetic/gift-desk";
import { SupportCenter } from "@/components/yaronetic/support-center";

function authText(error: { message?: string; code?: string } | null | undefined, fallback: string) {
  const blob = `${error?.code ?? ""} ${error?.message ?? ""}`;
  if (/invalid password|INVALID_PASSWORD/i.test(blob)) return txNow({ ru: "Неверный текущий пароль", en: "Incorrect current password", kk: "Ағымдағы құпиясөз қате" });
  if (/too short|TOO_SHORT/i.test(blob)) return txNow({ ru: "Пароль должен быть не короче 8 символов", en: "Use at least 8 characters for the password", kk: "Құпиясөз кемінде 8 таңбадан тұруы керек" });
  if (/too long|TOO_LONG/i.test(blob)) return txNow({ ru: "Пароль слишком длинный", en: "The password is too long", kk: "Құпиясөз тым ұзын" });
  return fallback;
}

class ProfileUiError extends Error {}

function profileError(error: unknown, fallback: string) {
  return error instanceof ProfileUiError ? error.message : localizeKnownUiError(error, readUiLang()) ?? fallback;
}

async function fileToJpeg(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) throw new ProfileUiError(txNow({ ru: "Выберите фотографию", en: "Choose a photo", kk: "Фотосуретті таңдаңыз" }));
  if (file.size > 8_000_000) throw new ProfileUiError(txNow({ ru: "Файл больше 8 МБ", en: "The file exceeds 8 MB", kk: "Файл 8 МБ-тан асады" }));
  const bitmap = await createImageBitmap(file);
  const max = 256;
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new ProfileUiError(txNow({ ru: "Не удалось обработать фото", en: "Could not process the photo", kk: "Фотосуретті өңдеу мүмкін болмады" }));
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82));
  if (!blob) throw new ProfileUiError(txNow({ ru: "Не удалось обработать фото", en: "Could not process the photo", kk: "Фотосуретті өңдеу мүмкін болмады" }));
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
}

export function UserButton({ compact = false, onTheme, theme }: { compact?: boolean; onTheme?: () => void; theme?: "dark" | "light" } = {}) {
  const user = useCurrentUser();
  const lang = useLang();
  const tx = useTx();
  const release = useReleaseFlag();
  if (!user) return null;
  const label = user.displayName || user.primaryEmail || ui(lang, "menuProfile");
  return <button type="button" aria-label={ui(lang, "menuProfile")} aria-haspopup="dialog" className={compact ? "press relative grid size-11 place-items-center rounded-full border border-line bg-elev" : "press relative flex min-h-11 min-w-0 items-center gap-2 rounded-2xl border border-line bg-elev py-1 pr-3 pl-1"} onClick={() => openPersonCard(user.id)}>
    <PersonFace name={label} image={user.profileImageUrl} size={36} userId={user.id} pressable={false} />
    {compact ? null : <span className="truncate text-sm">{label}</span>}
    {release ? <span className="absolute -right-0.5 -top-0.5 size-2 rounded-full bg-accent" aria-label={tx({ ru: "Есть обновление", en: "Update available", kk: "Жаңарту бар" })} /> : null}
  </button>;
}

/** One host prevents duplicate panels when avatar buttons exist in several layouts. */
export function AccountPanelHost() {
  const tx = useTx();
  const user = useCurrentUser();
  const [view, setView] = useState<AccountPanel | null>(null);
  const [previous, setPrevious] = useState<AccountPanel | null>(null);
  const [sound, setSound] = useState(true);
  const [signingOut, setSigningOut] = useState(false);
  const [support, setSupport] = useState(false);
  const [light, setLight] = useState(false);
  const release = useReleaseFlag();
  useEffect(() => {
    const open = (event: Event) => { const next = (event as CustomEvent<AccountPanel>).detail; if (["profile", "settings", "about"].includes(next)) { setPrevious(null); setView(next); setLight(document.documentElement.classList.contains("light")); } };
    const soundState = () => setSound(soundsEnabled()); soundState();
    window.addEventListener("vv-account-panel", open); window.addEventListener("vvvion-sounds", soundState);
    return () => { window.removeEventListener("vv-account-panel", open); window.removeEventListener("vvvion-sounds", soundState); };
  }, []);
  useEffect(() => { setView(null); setSupport(false); }, [user?.id]);
  function go(next: AccountPanel) { setPrevious(view); setView(next); }
  function back() { if (previous) { setView(previous); setPrevious(null); } else { setView(null); if (user) openPersonCard(user.id); } }
  useEffect(() => { if (!view) return; return pushBackLayer(back); }, [view, previous, user?.id]);
  useEffect(() => { if (!view || !support) return; return pushBackLayer(() => setSupport(false)); }, [view, support]);
  if (!view || !user) return null;
  const label = user.displayName || user.primaryEmail || tx({ ru: "Профиль", en: "Profile", kk: "Профиль" });
  let content: ReactNode;
  if (view === "profile") content = <ProfileSheet label={label} email={user.primaryEmail} image={user.profileImageUrl} userId={user.id} onClose={back} />;
  else if (view === "about") content = <AboutSheet onClose={back} />;
  else content = <AccountSettings
    label={label} image={user.profileImageUrl} userId={user.id} light={light} sound={sound}
    signingOut={signingOut} showSignOut={!hasGateSessionMarker()} showUpdate={release} suspended={support}
    onClose={() => setView(null)} onProfile={() => go("profile")} onAbout={() => go("about")} onSupport={() => setSupport(true)}
    onTheme={() => {
      const next = !light;
      setLight(next);
      window.dispatchEvent(new CustomEvent("vv-theme-request", { detail: next ? "light" : "dark" }));
    }}
    onSound={() => {
      const next = !soundsEnabled();
      setSoundsEnabled(next);
      if (next) playSound("notice", true);
    }}
    onSignOut={() => {
      setSigningOut(true);
      void signOut().catch(() => {
        setSigningOut(false);
        toast.error(tx({ ru: "Не удалось выйти", en: "Could not sign out", kk: "Шығу мүмкін болмады" }));
      });
    }}
  />;
  return createPortal(<div className="relative z-[220]">{content}{support ? <SupportCenter onClose={() => setSupport(false)} /> : null}</div>, document.body);
}

function AccountSettings({ label, image, userId, light, sound, signingOut, showSignOut, showUpdate, suspended,
  onClose, onProfile, onAbout, onSupport, onTheme, onSound, onSignOut }: {
  label: string; image: string | null; userId: string; light: boolean; sound: boolean; signingOut: boolean;
  showSignOut: boolean; showUpdate: boolean; suspended: boolean;
  onClose: () => void; onProfile: () => void; onAbout: () => void; onSupport: () => void;
  onTheme: () => void; onSound: () => void; onSignOut: () => void;
}) {
  const tx = useTx();
  const panel = useRef<HTMLElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const supportButton = useRef<HTMLButtonElement>(null);
  const wasSuspended = useRef(false);
  useEffect(() => {
    const previous = document.activeElement;
    close.current?.focus({ preventScroll: true });
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);
  useEffect(() => {
    if (!suspended && wasSuspended.current) supportButton.current?.focus({ preventScroll: true });
    wasSuspended.current = suspended;
  }, [suspended]);
  function trap(event: KeyboardEvent<HTMLElement>) {
    if (suspended) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== "Tab") return;
    const items = [...(panel.current?.querySelectorAll<HTMLElement>(
      "button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), [tabindex='0']",
    ) ?? [])].filter(item => item.getClientRects().length > 0 && !item.closest("[inert]"));
    const first = items[0], last = items.at(-1);
    if (first && last && document.activeElement === (event.shiftKey ? first : last)) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    }
  }
  return <div className="vv-sheet-scrim fixed inset-0 flex items-end justify-center sm:items-center sm:p-3" onClick={onClose}>
    <section
      ref={panel} role="dialog" aria-modal={!suspended} inert={suspended} aria-hidden={suspended || undefined}
      aria-label={tx({ ru: "Настройки аккаунта", en: "Account settings", kk: "Аккаунт баптаулары" })}
      className="vv-sheet vv-account-settings" onClick={event => event.stopPropagation()} onKeyDown={trap}
    >
      <header className="vv-account-settings-head sticky top-0 z-10 flex min-w-0 items-center gap-3 px-3 py-3 sm:px-5">
        <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-accent/15 text-accent" aria-hidden="true"><SlidersHorizontal className="size-5" /></span>
        <div className="min-w-0 flex-1">
          <h2 className="break-words text-xl font-semibold">{tx({ ru: "Настройки", en: "Settings", kk: "Баптаулар" })}</h2>
          <p className="text-xs text-muted">{tx({ ru: "Аккаунт и оформление", en: "Account and appearance", kk: "Аккаунт және көрініс" })}</p>
        </div>
        <button ref={close} type="button" aria-label={tx({ ru: "Закрыть настройки", en: "Close settings", kk: "Баптауларды жабу" })} className="vv-account-settings-close press grid size-11 shrink-0 place-items-center rounded-xl bg-subtle text-muted hover:text-fg" onClick={onClose}><X className="size-5" aria-hidden="true" /></button>
      </header>
      <div className="vv-account-settings-layout px-3 pt-3 sm:px-5 sm:pt-5">
        <div className="min-w-0 space-y-3">
          <section className="vv-account-settings-group overflow-hidden">
            <div className="flex min-w-0 items-center gap-3 px-3 py-4">
              <PersonFace name={label} image={image} size={44} userId={userId} pressable={false} />
              <div className="min-w-0">
                <h3 className="break-words text-sm font-semibold">{label}</h3>
                <p className="text-xs text-muted">{tx({ ru: "Аккаунт VVVion", en: "VVVion account", kk: "VVVion аккаунты" })}</p>
              </div>
            </div>
            <div className="border-t border-line"><SettingsTile icon={UserRound} onClick={onProfile}>
              {tx({ ru: "Редактировать профиль и аккаунт", en: "Edit profile and account", kk: "Профиль мен аккаунтты өңдеу" })}
            </SettingsTile></div>
          </section>
          <section className="vv-account-settings-group overflow-hidden">
            <SettingsTile icon={Info} onClick={onAbout} trailing={showUpdate ? <span className="rounded-full bg-accent/15 px-2 py-1 text-xs text-accent">{tx({ ru: "Новое", en: "New", kk: "Жаңа" })}</span> : undefined}>
              {tx({ ru: "О проекте и обновления", en: "About and updates", kk: "Жоба туралы және жаңартулар" })}
            </SettingsTile>
            <SettingsTile icon={Headphones} buttonRef={supportButton} onClick={onSupport}>
              {tx({ ru: "Поддержка", en: "Support", kk: "Қолдау" })}
            </SettingsTile>
          </section>
        </div>
        <div className="min-w-0 space-y-3">
          <section className="vv-account-settings-group p-3 sm:p-4">
            <div className="mb-2 flex items-center gap-2 text-sm font-semibold"><Globe2 className="size-[18px] text-accent" aria-hidden="true" />{tx({ ru: "Язык и регион", en: "Language and region", kk: "Тіл және аймақ" })}</div>
            <LangSwitch />
          </section>
          <section className="vv-account-settings-group overflow-hidden">
            <SettingsTile icon={light ? Moon : Sun} onClick={onTheme}>
              {light ? tx({ ru: "Включить тёмную тему", en: "Switch to dark theme", kk: "Қараңғы тақырыпты қосу" }) : tx({ ru: "Включить светлую тему", en: "Switch to light theme", kk: "Ашық тақырыпты қосу" })}
            </SettingsTile>
            <SettingsTile icon={sound ? Volume2 : VolumeX} onClick={onSound} pressed={sound}
              trailing={<span aria-hidden="true" className={`relative h-5 w-9 shrink-0 rounded-full border border-line-strong ${sound ? "bg-accent" : "bg-subtle"}`}><span className={`absolute top-0.5 size-3.5 rounded-full ${sound ? "end-0.5 bg-accent-fg" : "start-0.5 bg-muted"}`} /></span>}>
              {sound ? tx({ ru: "Звук включён", en: "Sound on", kk: "Дыбыс қосулы" }) : tx({ ru: "Звук выключен", en: "Sound off", kk: "Дыбыс өшірулі" })}
            </SettingsTile>
          </section>
          <ServiceStatus compact />
          {showSignOut ? <section className="vv-account-settings-group overflow-hidden">
            <SettingsTile icon={LogOut} danger disabled={signingOut} onClick={onSignOut}>
              {signingOut ? tx({ ru: "Выходим…", en: "Signing out…", kk: "Шығуда…" }) : tx({ ru: "Выйти из аккаунта", en: "Sign out", kk: "Аккаунттан шығу" })}
            </SettingsTile>
          </section> : null}
        </div>
      </div>
    </section>
  </div>;
}

function SettingsTile({ icon: Icon, onClick, children, danger, disabled, pressed, trailing, buttonRef }: {
  icon: LucideIcon; onClick: () => void; children: ReactNode; danger?: boolean; disabled?: boolean;
  pressed?: boolean; trailing?: ReactNode; buttonRef?: { current: HTMLButtonElement | null };
}) {
  return <button ref={buttonRef} type="button" disabled={disabled} aria-pressed={pressed}
    className={`vv-account-settings-tile press flex min-h-12 w-full min-w-0 items-center gap-2.5 px-3 py-2 text-start text-sm font-medium hover:bg-subtle disabled:opacity-50 ${danger ? "text-danger" : ""}`} onClick={onClick}>
    <span className={`grid size-8 shrink-0 place-items-center rounded-xl ${danger ? "bg-danger/10" : "bg-accent/10 text-accent"}`} aria-hidden="true"><Icon className="size-[18px]" /></span>
    <span className="min-w-0 flex-1 break-words">{children}</span>
    {trailing ?? <ChevronRight className="size-4 shrink-0 text-muted rtl:rotate-180" aria-hidden="true" />}
  </button>;
}

function ProfileSheet({
  label,
  email,
  image,
  userId,
  onClose,
}: {
  label: string;
  email: string | null;
  image: string | null;
  userId: string;
  onClose: () => void;
}) {
  const tx = useTx();
  const fileRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(label);
  const [photo, setPhoto] = useState(image);
  const [shownEmail, setShownEmail] = useState(email ?? "");
  const [verified, setVerified] = useState<boolean | null>(null);
  const [currentPassword, setCurrentPassword] = useState("");
  const [nextPassword, setNextPassword] = useState("");
  const [proof, setProof] = useState("");
  const [resetKey, setResetKey] = useState(0);
  const [deletePassword, setDeletePassword] = useState("");
  const [showNext, setShowNext] = useState(false);
  const [busy, setBusy] = useState(false);

  async function upload(file: File) {
    setBusy(true);
    try {
      const saved = await saveAvatar({ data: { data: await fileToJpeg(file) } });
      const { error } = await authClient.updateUser({ image: saved.image });
      if (error) throw new ProfileUiError(authText(error, tx({ ru: "Не удалось показать фото в сессии", en: "Could not update the session photo", kk: "Сеанс фотосын жаңарту мүмкін болмады" })));
      setPhoto(saved.image);
      toast(tx({ ru: "Фото сохранено", en: "Photo saved", kk: "Фото сақталды" }));
    } catch (err) {
      toast.error(profileError(err, tx({ ru: "Не удалось сохранить фото", en: "Could not save the photo", kk: "Фотосуретті сақтау мүмкін болмады" })));
    } finally {
      setBusy(false);
    }
  }

  async function removePhoto() {
    setBusy(true);
    try {
      await clearAvatar();
      const { error } = await authClient.updateUser({ image: null });
      if (error) throw new ProfileUiError(authText(error, tx({ ru: "Не удалось убрать фото", en: "Could not remove the photo", kk: "Фотосуретті өшіру мүмкін болмады" })));
      setPhoto(null);
      toast(tx({ ru: "Фото убрано", en: "Photo removed", kk: "Фото өшірілді" }));
    } catch (err) {
      toast.error(profileError(err, tx({ ru: "Не удалось убрать фото", en: "Could not remove the photo", kk: "Фотосуретті өшіру мүмкін болмады" })));
    } finally {
      setBusy(false);
    }
  }

  async function saveName(event: FormEvent) {
    event.preventDefault();
    const next = name.trim().slice(0, 48);
    if (next.length < 1) {
      toast.error(tx({ ru: "Напишите логин", en: "Enter a display name", kk: "Көрсетілетін атты енгізіңіз" }));
      return;
    }
    setBusy(true);
    try {
      const { error } = await authClient.updateUser({ name: next });
      if (error) throw new ProfileUiError(authText(error, tx({ ru: "Не удалось сохранить логин", en: "Could not save the display name", kk: "Көрсетілетін атты сақтау мүмкін болмады" })));
      setName(next);
      toast(tx({ ru: "Логин сохранён", en: "Display name saved", kk: "Ат сақталды" }));
    } catch (err) {
      toast.error(profileError(err, tx({ ru: "Не удалось сохранить логин", en: "Could not save the display name", kk: "Көрсетілетін атты сақтау мүмкін болмады" })));
    } finally {
      setBusy(false);
    }
  }

  async function savePassword(event: FormEvent) {
    event.preventDefault();
    if (nextPassword.length < 8) {
      toast.error(tx({ ru: "Новый пароль должен быть не короче 8 символов", en: "Use at least 8 characters for the new password", kk: "Жаңа құпиясөз кемінде 8 таңбадан тұруы керек" }));
      return;
    }
    if (!proof) {
      toast.error(tx({ ru: "Подтвердите, что вы не робот.", en: "Confirm you are not a robot.", kk: "Робот емес екеніңізді растаңыз." }));
      return;
    }
    setBusy(true);
    try {
      await changeAccountPassword({ data: { current: currentPassword, next: nextPassword, proof } });
      setCurrentPassword("");
      setNextPassword("");
      setProof("");
      rememberBearer(null);
      toast(tx({ ru: "Пароль изменён. Войдите заново — остальные входы закрыты.", en: "Password changed. Sign in again; all other sessions have ended.", kk: "Құпиясөз өзгерді. Қайта кіріңіз: басқа сеанстар жабылды." }));
      await signOut("/login").catch(() => {
        window.location.href = "/login";
      });
    } catch (err) {
      setProof("");
      setResetKey((value) => value + 1);
      toast.error(profileError(err, tx({ ru: "Не удалось сменить пароль", en: "Could not change the password", kk: "Құпиясөзді өзгерту мүмкін болмады" })));
    } finally {
      setBusy(false);
    }
  }

  async function removeAccount(event: FormEvent) {
    event.preventDefault();
    if (!deletePassword) {
      toast.error(tx({ ru: "Введите пароль, чтобы удалить аккаунт", en: "Enter your password to delete the account", kk: "Аккаунтты жою үшін құпиясөзді енгізіңіз" }));
      return;
    }
    if (!window.confirm(tx({ ru: "Удалить аккаунт навсегда? Диалоги, книги и переписки этого входа исчезнут.", en: "Permanently delete this account? Its chats, books and messages will be deleted.", kk: "Аккаунтты біржола жою керек пе? Чаттар, кітаптар мен хаттар жойылады." }))) return;
    setBusy(true);
    try {
      const { unregisterPushToken } = await import("@/lib/app-bridge");
      await unregisterPushToken().catch(() => undefined);
      const { error } = await authClient.deleteUser({ password: deletePassword });
      if (error) throw new ProfileUiError(authText(error, tx({ ru: "Не удалось удалить аккаунт", en: "Could not delete the account", kk: "Аккаунтты жою мүмкін болмады" })));
      rememberBearer(null);
      await forgetLocalChats().catch(() => undefined);
      window.location.href = "/";
    } catch (err) {
      toast.error(profileError(err, tx({ ru: "Не удалось удалить аккаунт", en: "Could not delete the account", kk: "Аккаунтты жою мүмкін болмады" })));
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/45">
      <button type="button" className="absolute inset-0" aria-label={tx({ ru: "Закрыть профиль", en: "Close profile", kk: "Профильді жабу" })} onClick={onClose} />
      <div className="relative flex h-full w-full max-w-md flex-col overflow-y-auto border-l border-line bg-bg">
        <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-line bg-bg/90 px-4 py-3 backdrop-blur">
          <div className="flex min-w-0 items-center gap-1">
            <BackButton onClick={onClose} label={tx({ ru: "Назад", en: "Back", kk: "Артқа" })} />
            <h2 className="truncate font-serif text-2xl tracking-tight">{tx({ ru: "Редактирование", en: "Edit profile", kk: "Профильді өңдеу" })}</h2>
          </div>
          <button type="button" className="press hidden h-10 rounded-xl px-3 text-sm text-muted md:inline-flex" onClick={onClose}>
            {tx({ ru: "Закрыть", en: "Close", kk: "Жабу" })}
          </button>
        </div>
        <div className="px-4 pt-6 pb-10">
          <div className="flex flex-col items-center text-center">
            <PersonFace name={name || label} image={photo} size={96} userId={userId} pressable={false} />
            <p className="mt-3 font-serif text-3xl tracking-tight">{name.trim() || label}</p>
            {shownEmail ? (
              <button
                type="button"
                className="press mt-1 inline-flex max-w-full items-center gap-1.5 text-sm text-muted"
                onClick={() => {
                  navigator.clipboard.writeText(shownEmail).then(
                    () => toast(tx({ ru: "Почта скопирована", en: "Email copied", kk: "Электрондық пошта көшірілді" })),
                    () => toast(shownEmail),
                  );
                }}
              >
                <span className="truncate">{shownEmail}</span>
                <Copy className="size-3.5 shrink-0" />
              </button>
            ) : null}
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <button
                type="button"
                disabled={busy}
                className="press h-10 rounded-xl bg-accent px-3 text-sm font-medium text-accent-fg disabled:opacity-40"
                onClick={() => fileRef.current?.click()}
              >
                {tx({ ru: "Сменить фото", en: "Change photo", kk: "Фотосуретті ауыстыру" })}
              </button>
              {photo ? (
                <button type="button" disabled={busy} className="press h-10 rounded-xl border border-line px-3 text-sm disabled:opacity-40" onClick={() => void removePhoto()}>
                  {tx({ ru: "Убрать", en: "Remove", kk: "Алып тастау" })}
                </button>
              ) : null}
            </div>
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) void upload(file);
              }}
            />
          </div>

          <form className="mt-6 space-y-2 rounded-3xl border border-line bg-elev p-4" onSubmit={(event) => void saveName(event)}>
            <p className="text-sm font-medium">{tx({ ru: "Как вас видят", en: "How others see you", kk: "Басқалар сізді қалай көреді" })}</p>
            <p className="text-xs text-faint">{tx({ ru: "Логин виден в круге, в сообщениях и в заявках. Почта — отдельно, для входа.", en: "Your display name appears in Circle, messages, and requests. Your email is for signing in.", kk: "Атыңыз Шеңберде, хабарламаларда және өтінімдерде көрінеді. Электрондық пошта кіру үшін қажет." })}</p>
            <label className="block text-xs text-faint">
              {tx({ ru: "Логин", en: "Display name", kk: "Көрсетілетін ат" })}
              <input className="field mt-1" value={name} maxLength={48} onChange={(event) => setName(event.target.value)} />
            </label>
            <button type="submit" disabled={busy} className="press h-11 w-full rounded-2xl border border-line px-3 text-sm disabled:opacity-40">
              {tx({ ru: "Сохранить логин", en: "Save display name", kk: "Атты сақтау" })}
            </button>
          </form>
          <HandleCard />

          <GiftCollectionCard />
          <FactsCard />
          <AchievementsCard />
          <SoundCard />
          <PushSettingsCard />
          <MailAccount
            onStatus={(value) => {
              setVerified(value);
              if (value) window.dispatchEvent(new Event("vvvion-achievements"));
            }}
            onEmail={setShownEmail}
          />
          <PremiumCard verified={verified} />
          <TelegramCard />

          <form className="mt-4 space-y-2 rounded-3xl border border-line bg-elev p-4" onSubmit={(event) => void savePassword(event)}>
            <p className="text-sm font-medium">{tx({ ru: "Пароль", en: "Password", kk: "Құпиясөз" })}</p>
            {verified === false ? (
              <p className="text-xs leading-relaxed text-faint">{tx({ ru: "Смена пароля откроется после подтверждения почты.", en: "Verify your email before changing your password.", kk: "Құпиясөзді өзгерту үшін электрондық поштаңызды растаңыз." })}</p>
            ) : (
              <>
                <p className="text-xs text-faint">{tx({ ru: "После смены все устройства выйдут из аккаунта, включая это.", en: "Changing your password signs you out on all devices, including this one.", kk: "Құпиясөзді өзгерткенде барлық құрылғыдағы сеанстар жабылады." })}</p>
                <input
                  className="field"
                  type="password"
                  autoComplete="current-password"
                  placeholder={tx({ ru: "Текущий пароль", en: "Current password", kk: "Ағымдағы құпиясөз" })}
                  value={currentPassword}
                  onChange={(event) => setCurrentPassword(event.target.value)}
                />
                <div className="relative">
                  <input
                    className="field pr-12"
                    type={showNext ? "text" : "password"}
                    autoComplete="new-password"
                    placeholder={tx({ ru: "Новый пароль", en: "New password", kk: "Жаңа құпиясөз" })}
                    value={nextPassword}
                    onChange={(event) => setNextPassword(event.target.value)}
                  />
                  <button
                    type="button"
                    className="press absolute top-1/2 right-2 grid size-9 -translate-y-1/2 place-items-center rounded-xl text-muted"
                    aria-label={showNext ? tx({ ru: "Скрыть пароль", en: "Hide password", kk: "Құпиясөзді жасыру" }) : tx({ ru: "Показать пароль", en: "Show password", kk: "Құпиясөзді көрсету" })}
                    onClick={() => setShowNext((value) => !value)}
                  >
                    {showNext ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
                <HumanCheck resetKey={resetKey} onPayload={setProof} />
                <button type="submit" disabled={busy || verified === null} className="press h-11 w-full rounded-2xl border border-line px-3 text-sm disabled:opacity-40">
                  {tx({ ru: "Сменить пароль", en: "Change password", kk: "Құпиясөзді өзгерту" })}
                </button>
              </>
            )}
          </form>

          <SessionsCard />

          <form className="mt-4 space-y-2 rounded-3xl border border-danger/30 bg-elev p-4" onSubmit={(event) => void removeAccount(event)}>
            <p className="text-sm font-medium text-danger">{tx({ ru: "Удалить аккаунт", en: "Delete account", kk: "Аккаунтты жою" })}</p>
            <p className="text-xs text-faint">{tx({ ru: "Пропадёт вход, история чата, полка и переписки. Это нельзя отменить.", en: "Your account, chat history, bookshelf and messages will be deleted. This cannot be undone.", kk: "Аккаунт, чат тарихы, кітап сөресі мен хаттар жойылады. Бұл әрекетті қайтару мүмкін емес." })}</p>
            <input
              className="field"
              type="password"
              autoComplete="current-password"
              placeholder={tx({ ru: "Пароль для подтверждения", en: "Password to confirm", kk: "Растау құпиясөзі" })}
              value={deletePassword}
              onChange={(event) => setDeletePassword(event.target.value)}
            />
            <button type="submit" disabled={busy} className="press h-11 w-full rounded-2xl bg-danger px-3 text-sm font-medium text-white disabled:opacity-40">
              {tx({ ru: "Удалить навсегда", en: "Delete permanently", kk: "Біржола жою" })}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

function SessionsCard() {
  const tx = useTx();
  const locale = uiLocale(useLang());
  const [rows, setRows] = useState<OwnSession[] | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void listOwnSessions()
      .then(setRows)
      .catch(() => setRows([]));
  }, []);
  async function drop(id: string) {
    setBusy(true);
    try {
      const result = await revokeOwnSession({ data: id });
      if (result.current) {
        rememberBearer(null);
        await signOut("/login").catch(() => {
          window.location.href = "/login";
        });
        return;
      }
      setRows((current) => current?.filter((row) => row.id !== id) ?? []);
      toast(tx({ ru: "Вход закрыт", en: "Session ended", kk: "Сеанс жабылды" }));
    } catch (err) {
      toast.error(localizeKnownUiError(err, readUiLang()) ?? txNow({ ru: "Не удалось закрыть вход", en: "Could not close this session", kk: "Бұл сеансты жабу мүмкін болмады" }));
    } finally {
      setBusy(false);
    }
  }
  async function dropAll() {
    if (!window.confirm(tx({ ru: "Выйти на всех устройствах, включая это?", en: "Sign out on every device, including this one?", kk: "Осы құрылғыны қоса алғанда, барлық құрылғыдан шығасыз ба?" }))) return;
    setBusy(true);
    try {
      await revokeEverySession();
      rememberBearer(null);
      toast(tx({ ru: "Все входы закрыты", en: "All sessions ended", kk: "Барлық сеанс жабылды" }));
      await signOut("/login").catch(() => {
        window.location.href = "/login";
      });
    } catch (err) {
      toast.error(localizeKnownUiError(err, readUiLang()) ?? txNow({ ru: "Не удалось закрыть входы", en: "Could not close your sessions", kk: "Сеанстарды жабу мүмкін болмады" }));
      setBusy(false);
    }
  }
  return (
    <section className="mt-4 space-y-2 rounded-3xl border border-line bg-elev p-4">
      <p className="text-sm font-medium">{tx({ ru: "Входы", en: "Sessions", kk: "Сеанстар" })}</p>
      <p className="text-xs text-faint">{tx({ ru: "Устройства, где этот аккаунт сейчас открыт.", en: "Devices currently signed in to this account.", kk: "Осы аккаунтқа кіріп тұрған құрылғылар." })}</p>
      {rows === null ? <PageLoader compact /> : null}
      {rows?.length === 0 ? <p className="text-xs text-faint">{tx({ ru: "Других входов не видно.", en: "No other sessions.", kk: "Басқа сеанстар жоқ." })}</p> : null}
      <ul className="space-y-2">
        {rows?.map((row) => (
          <li key={row.id} className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate text-sm">{row.label}{row.current ? tx({ ru: " · этот", en: " · this device", kk: " · осы құрылғы" }) : ""}</p>
              <p className="text-xs text-faint">{row.at ? new Date(row.at).toLocaleString(locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : ""}</p>
            </div>
            <button type="button" disabled={busy} className="press h-9 shrink-0 rounded-xl border border-line px-2 text-xs disabled:opacity-40" onClick={() => void drop(row.id)}>
              {tx({ ru: "Выйти", en: "Sign out", kk: "Шығу" })}
            </button>
          </li>
        ))}
      </ul>
      <button type="button" disabled={busy} className="press h-10 w-full rounded-xl border border-line text-sm disabled:opacity-40" onClick={() => void dropAll()}>
        {tx({ ru: "Выйти везде", en: "Sign out everywhere", kk: "Барлық құрылғыдан шығу" })}
      </button>
    </section>
  );
}

function PremiumCard({ verified }: { verified: boolean | null }) {
  const tx = useTx();
  const locale = uiLocale(useLang());
  const [state, setState] = useState<PremiumState | null>(null);
  const [balance, setBalance] = useState(0);
  const [open, setOpen] = useState(false);
  const [fill, setFill] = useState(false);
  const [need, setNeed] = useState<number | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const key = useRef<string | null>(null);
  function reload() {
    void getPremium().then(setState).catch(() => setState(null));
    void getBank().then((bank) => setBalance(bank.balance)).catch(() => undefined);
  }
  useEffect(() => {
    reload();
  }, []);
  const until = state?.until ? new Date(state.until) : null;
  const untilText = until && !Number.isNaN(until.getTime()) ? until.toLocaleDateString(locale, { day: "numeric", month: "long" }) : "";
  return (
    <section className="mt-4 overflow-hidden rounded-3xl border border-line bg-elev">
      <div className="border-b border-line bg-[color-mix(in_oklab,#6e5ad6_18%,var(--elev))] px-4 py-4">
        <p className="text-xs tracking-[0.22em] text-muted">VVVION PREMIUM</p>
        <h3 className="mt-1 font-serif text-3xl tracking-tight">{state?.active ? tx({ ru: "Действует", en: "Active", kk: "Белсенді" }) : tx({ ru: "30 дней", en: "30 days", kk: "30 күн" })}</h3>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          {state?.active
            ? tx({ ru: `Подписка до ${untilText}. Продлить можно в магазине или здесь.`, en: `Subscribed until ${untilText}. Renew here or in the shop.`, kk: `Жазылым ${untilText} дейін жарамды. Осында немесе дүкенде ұзартыңыз.` })
            : tx({ ru: "Пока подписка действует: дневной лимит вдвое выше, если он задан, плюс 500 МБ на диске и все персонажи без отдельной покупки.", en: "While active: double the daily limits where applicable, plus 500 MB of disk space and all characters.", kk: "Жазылым белсенді кезде күндік лимит бар болса екі еселенеді. Дискіде 500 МБ және барлық кейіпкер қолжетімді." })}
        </p>
        <p className="mt-3 font-serif text-2xl tabular-nums">{fmtVub(state?.price ?? 2500)}</p>
        <p className="text-xs text-muted">{fmtRubApprox(state?.price ?? 2500)}</p>
      </div>
      <ul className="space-y-2 px-4 py-4 text-sm leading-relaxed text-muted">
        <li>{tx({ ru: "Двойной дневной лимит запросов и токенов.", en: "Double the daily request and token limits.", kk: "Сұраулар мен токендердің күндік лимиті екі есе жоғары." })}</li>
        <li>{tx({ ru: "500 МБ на диске, пока подписка не кончилась.", en: "500 MB of disk space while the plan is active.", kk: "Жазылым белсенді кезде дискіде 500 МБ." })}</li>
        <li>{tx({ ru: "Персонажи из магазина доступны без покупки.", en: "Shop characters at no extra cost.", kk: "Дүкен кейіпкерлері қосымша төлемсіз қолжетімді." })}</li>
        <li>{tx({ ru: "Сиреневая окантовка аватарки в круге.", en: "A lilac avatar border in Circle.", kk: "Шеңбердегі аватардың ақшыл күлгін жиегі." })}</li>
      </ul>
      <div className="px-4 pb-4">
        {verified === false ? (
          <VerifyMailButton onVerified={reload} label={tx({ ru: "Подтвердить почту", en: "Verify email", kk: "Поштаны растау" })} />
        ) : (
          <button
            type="button"
            disabled={busy || state === null}
            className="press min-h-11 w-full rounded-2xl bg-accent text-sm font-medium text-accent-fg disabled:opacity-40"
            onClick={() => setOpen(true)}
          >
            {state?.active ? tx({ ru: "Продлить", en: "Renew", kk: "Ұзарту" }) : tx({ ru: "Открыть", en: "Subscribe", kk: "Жазылу" })}
          </button>
        )}
      </div>
      <PurchaseSheet
        open={open && Boolean(state)}
        title="Premium"
        price={state?.price ?? 2500}
        balance={balance}
        detail={tx({ ru: `Срок подписки: ${state?.days ?? 30} дн.`, en: `Subscription duration (days): ${state?.days ?? 30}.`, kk: `Жазылым мерзімі (күн): ${state?.days ?? 30}.` })}
        busy={busy}
        onClose={() => setOpen(false)}
        onTopup={(short) => {
          setOpen(false);
          setNeed(short);
          setFill(true);
        }}
        onConfirm={() => {
          if (!state) return;
          if (!key.current) key.current = crypto.randomUUID();
          setBusy(true);
          void fetch("/api/shop/purchase", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ sku: "premium", idempotencyKey: key.current }),
          })
            .then(async (res) => {
              const body = (await res.json().catch(() => ({}))) as { message?: string };
              if (!res.ok) throw new Error(body.message || tx({ ru: "Подписка недоступна", en: "Subscription unavailable", kk: "Жазылым қолжетімсіз" }));
              key.current = null;
              reload();
              refreshFaceMarks();
              toast(tx({ ru: "Подписка открыта", en: "Subscription activated", kk: "Жазылым қосылды" }));
              setOpen(false);
            })
            .catch((err: unknown) => {
              toast.error(localizeKnownUiError(err, readUiLang()) ?? tx({ ru: "Подписка недоступна", en: "Subscription unavailable", kk: "Жазылым қолжетімсіз" }));
            })
            .finally(() => setBusy(false));
        }}
      />
      <TopupSheet open={fill} needVub={need} returnTo="shop" onClose={() => setFill(false)} onPaid={reload} />
    </section>
  );
}

function maskBirth(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return match ? `${match[3]}.${match[2]}.${match[1]}` : "";
}

function typeBirth(value: string): string {
  const digits = value.replace(/\D/g, "").slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}.${digits.slice(2)}`;
  return `${digits.slice(0, 2)}.${digits.slice(2, 4)}.${digits.slice(4)}`;
}

function isoBirth(mask: string): string {
  const match = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(mask);
  return match ? `${match[3]}-${match[2]}-${match[1]}` : "";
}

function FactsCard() {
  const tx = useTx();
  const [country, setCountry] = useState("");
  const [city, setCity] = useState("");
  const [birth, setBirth] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void getProfileFacts()
      .then((row) => {
        setCountry(row.country);
        setCity(row.city);
        setBirth(maskBirth(row.birthDate));
      })
      .catch(() => undefined);
  }, []);

  return (
    <form
      className="mt-4 space-y-2 rounded-3xl border border-line bg-elev p-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (busy) return;
        const stored = birth.trim() ? isoBirth(birth) : "";
        if (birth.trim() && !stored) {
          toast.error(tx({ ru: "Дата: ДД.ММ.ГГГГ", en: "Date format: DD.MM.YYYY", kk: "Күн пішімі: КК.АА.ЖЖЖЖ" }));
          return;
        }
        setBusy(true);
        void saveProfileFacts({ data: { country, city, birthDate: stored } })
          .then(() => {
            toast(tx({ ru: "Данные сохранены", en: "Details saved", kk: "Деректер сақталды" }));
            window.dispatchEvent(new Event("vvvion-achievements"));
          })
          .catch((err: unknown) => toast.error(localizeKnownUiError(err, readUiLang()) ?? tx({ ru: "Не удалось сохранить", en: "Could not save", kk: "Сақтау мүмкін болмады" })))
          .finally(() => setBusy(false));
      }}
    >
      <p className="text-sm font-medium">{tx({ ru: "О себе", en: "About you", kk: "Өзіңіз туралы" })}</p>
      <p className="text-[13px] text-muted">{tx({ ru: "Страна, город и дата рождения.", en: "Country, city and date of birth.", kk: "Ел, қала және туған күн." })}</p>
      <PlaceFields country={country} city={city} onCountry={setCountry} onCity={setCity} />
      <label className="block text-xs text-faint">
        {tx({ ru: "Дата рождения", en: "Date of birth", kk: "Туған күні" })}
        <input
          className="field mt-1"
          inputMode="numeric"
          autoComplete="bday"
          placeholder={tx({ ru: "ДД.ММ.ГГГГ", en: "DD.MM.YYYY", kk: "КК.АА.ЖЖЖЖ" })}
          value={birth}
          onChange={(event) => setBirth(typeBirth(event.target.value))}
        />
      </label>
      <button type="submit" disabled={busy} className="press h-11 w-full rounded-2xl border border-line px-3 text-sm disabled:opacity-40">
        {tx({ ru: "Сохранить", en: "Save", kk: "Сақтау" })}
      </button>
    </form>
  );
}

function AchievementsCard() {
  const tx = useTx();
  const lang = useLang();
  const [items, setItems] = useState<AchievementItem[] | null>(null);
  const [done, setDone] = useState(0);
  const [total, setTotal] = useState(0);
  const [earned, setEarned] = useState(0);

  useEffect(() => {
    const pull = () => {
      void getAchievements()
        .then((row) => {
          setItems(row.items);
          setDone(row.done);
          setTotal(row.total);
          setEarned(row.earned);
        })
        .catch(() => setItems([]));
    };
    pull();
    window.addEventListener("vvvion-achievements", pull);
    return () => window.removeEventListener("vvvion-achievements", pull);
  }, []);

  const list = (items ?? []).map(item => ({ ...item, ...localizeAchievement(item, lang) }));
  const width = total ? Math.round((done / total) * 100) : 0;
  return (
    <section className="mt-4 rounded-3xl border border-line bg-elev p-4">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-sm font-medium">{tx({ ru: "Достижения", en: "Achievements", kk: "Жетістіктер" })}</p>
        <p className="text-xs tabular-nums text-faint">{items ? tx({ ru: `${done} из ${total}`, en: `${done} of ${total}`, kk: `${done} / ${total}` }) : tx({ ru: "Считаем…", en: "Counting…", kk: "Есептелуде…" })}</p>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-subtle" role="progressbar" aria-valuenow={width} aria-valuemin={0} aria-valuemax={100}>
        <div className="h-full rounded-full bg-accent" style={{ width: `${width}%` }} />
      </div>
      <p className="mt-2 text-xs text-faint">{earned ? tx({ ru: `На карту начислено: ${earned} вуб.`, en: `Vubli earned: ${earned}`, kk: `Алынған Вубли: ${earned}` }) : tx({ ru: "За каждое — вубли на карту", en: "Earn Vubli for each achievement", kk: "Әр жетістік үшін Вубли беріледі" })}</p>
      <ul className="mt-3 space-y-2">
        {list.map((item) => (
          <li key={item.code} className="flex items-center gap-3">
            <span
              className={
                item.done
                  ? "grid size-8 shrink-0 place-items-center rounded-full bg-accent text-accent-fg"
                  : "grid size-8 shrink-0 place-items-center rounded-full border border-line text-xs tabular-nums text-faint"
              }
            >
              {item.done ? <Check className="size-4" /> : item.reward}
            </span>
            <div className="min-w-0 flex-1">
              <p className={item.done ? "text-sm" : "text-sm text-muted"}>{item.title}</p>
              <p className="text-xs text-faint">{item.text}</p>
            </div>
            <p className="shrink-0 text-xs tabular-nums text-faint">{item.done ? `+${item.reward}` : item.reward}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function SoundCard() {
  const tx = useTx();
  const [on, setOn] = useState(true);
  const [pack, setPack] = useState<SoundPack>("soft");
  useEffect(() => {
    const pull = () => {
      setOn(soundsEnabled());
      setPack(soundPack());
    };
    pull();
    window.addEventListener("vvvion-sounds", pull);
    return () => window.removeEventListener("vvvion-sounds", pull);
  }, []);
  const choices: { id: SoundPack; label: string }[] = [
    { id: "soft", label: tx({ ru: "Мягкий", en: "Soft", kk: "Жұмсақ" }) },
    { id: "glass", label: tx({ ru: "Стекло", en: "Glass", kk: "Шыны" }) },
    { id: "wood", label: tx({ ru: "Дерево", en: "Wood", kk: "Ағаш" }) },
    { id: "pulse", label: tx({ ru: "Пульс", en: "Pulse", kk: "Пульс" }) },
    { id: "drop", label: tx({ ru: "Капля", en: "Drop", kk: "Тамшы" }) },
  ];
  return (
    <section className="mt-4 rounded-3xl border border-line bg-elev p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-2 text-sm font-medium">
            {on ? <Volume2 className="size-4 text-muted" /> : <VolumeX className="size-4 text-muted" />}
            {tx({ ru: "Звук уведомлений", en: "Notification sound", kk: "Хабарлама дыбысы" })}
          </p>
          <p className="mt-1 text-xs text-faint">
            {tx({
              ru: "Короткие сигналы на тосты и новые сообщения. Можно сменить тембр или выключить совсем.",
              en: "Short cues for toasts and new messages. Change the tone or turn them off.",
              kk: "Тост пен жаңа хабарға қысқа дыбыс. Тембрді ауыстыруға немесе өшіруге болады.",
            })}
          </p>
        </div>
        <button
          type="button"
          aria-pressed={on}
          className={on ? "press h-10 shrink-0 rounded-xl bg-accent px-3 text-sm font-medium text-accent-fg" : "press h-10 shrink-0 rounded-xl border border-line px-3 text-sm"}
          onClick={() => {
            haptic("light");
            setSoundsEnabled(!on);
          }}
        >
          {on ? tx({ ru: "Вкл", en: "On", kk: "Қос" }) : tx({ ru: "Выкл", en: "Off", kk: "Өшір" })}
        </button>
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5" role="radiogroup" aria-label={tx({ ru: "Тембр", en: "Tone", kk: "Тембр" })}>
        {choices.map((item) => (
          <button
            key={item.id}
            type="button"
            role="radio"
            aria-checked={pack === item.id}
            className={pack === item.id ? "press h-9 rounded-xl bg-accent px-3 text-sm font-medium text-accent-fg" : "press h-9 rounded-xl border border-line px-3 text-sm"}
            onClick={() => {
              haptic("selection");
              setSoundPack(item.id);
              setPack(item.id);
              playSound("notice", true);
            }}
          >
            {item.label}
          </button>
        ))}
      </div>
    </section>
  );
}

function TelegramCard() {
  const tx = useTx();
  const [state, setState] = useState<TelegramLinkState | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pull = useCallback(async () => {
    const row = await getTelegramLink();
    setState(row);
    return row;
  }, []);
  useEffect(() => {
    pull().catch(() => setState({ configured: false, username: "", linked: false, handle: "" }));
  }, [pull]);
  useEffect(() => {
    if (!url) return;
    const timer = window.setInterval(() => {
      getTelegramLink()
        .then((row) => {
          setState(row);
          if (row.linked) {
            setUrl(null);
            toast(tx({ ru: "Telegram привязан к этому аккаунту", en: "Telegram linked to this account", kk: "Telegram осы аккаунтқа байланыстырылды" }));
          }
        })
        .catch(() => undefined);
    }, 3000);
    return () => window.clearInterval(timer);
  }, [url, tx]);

  async function link() {
    setBusy(true);
    try {
      const next = await startTelegramLink();
      setUrl(next.url);
    } catch (err) {
      toast.error(localizeKnownUiError(err, readUiLang()) ?? tx({ ru: "Не удалось подготовить ссылку", en: "Could not prepare the link", kk: "Сілтемені дайындау мүмкін болмады" }));
    } finally {
      setBusy(false);
    }
  }

  async function unlink() {
    setBusy(true);
    try {
      await stopTelegramLink();
      setUrl(null);
      setState((current) => (current ? { ...current, linked: false, handle: "" } : current));
      toast(tx({ ru: "Telegram отвязан", en: "Telegram unlinked", kk: "Telegram байланысы ажыратылды" }));
    } catch (err) {
      toast.error(localizeKnownUiError(err, readUiLang()) ?? tx({ ru: "Не удалось отвязать", en: "Could not unlink Telegram", kk: "Telegram байланысын ажырату мүмкін болмады" }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-4 rounded-3xl border border-line bg-elev p-4">
      <p className="flex items-center gap-2 text-sm font-medium">
        <Send className="size-4 text-muted" />
        {tx({ ru: "VVVion в Telegram", en: "VVVion on Telegram", kk: "Telegram-дағы VVVion" })}
      </p>
      <p className="mt-1 text-xs text-faint">{tx({ ru: "Тот же аккаунт, что и здесь. Пароль в бота писать не нужно: ссылка выдаётся, пока вы уже вошли.", en: "Use this same account. You get a link while signed in; never send your password to the bot.", kk: "Осы аккаунтты пайдаланыңыз. Аккаунтқа кіргенде сілтеме беріледі; ботқа құпиясөзді жазбаңыз." })}</p>
      {state === null ? (
        <PageLoader compact />
      ) : !state.configured ? (
        <p className="mt-3 text-sm text-muted">{tx({ ru: "Администратор ещё не подключил бота.", en: "An administrator has not connected the bot yet.", kk: "Әкімші ботты әлі қосқан жоқ." })}</p>
      ) : state.linked ? (
        <div className="mt-3">
          <p className="text-sm">
            {tx({ ru: "Подключён", en: "Linked", kk: "Қосылған" })}{state.handle ? ` · @${state.handle}` : ""}. {tx({
              ru: "ИИ-чат с моделями сайта, общая история, банк, книги и ролики. Файлы до 20 МБ сохраняются на Мегадиск.",
              en: "Use the same AI models, chat history, bank, books, and videos. Files of up to 20 MB are saved to Megadisk.",
              kk: "Сол ЖИ үлгілері, чат тарихы, банк, кітаптар мен бейнелер қолжетімді. 20 МБ-қа дейінгі файлдар Мегадискіге сақталады.",
            })}
          </p>
          <a href={`https://t.me/${state.username}`} target="_blank" rel="noreferrer" className="press mt-3 mr-2 inline-flex h-10 items-center rounded-xl bg-accent px-3 text-sm text-accent-fg">{tx({ ru: "Открыть бота", en: "Open bot", kk: "Ботты ашу" })}</a>
          <button type="button" disabled={busy} className="press mt-3 h-10 rounded-xl border border-line px-3 text-sm disabled:opacity-40" onClick={() => void unlink()}>
            {tx({ ru: "Отвязать", en: "Unlink", kk: "Ажырату" })}
          </button>
        </div>
      ) : (
        <div className="mt-3">
          <button type="button" disabled={busy} className="press h-10 rounded-xl bg-accent px-3 text-sm font-medium text-accent-fg disabled:opacity-40" onClick={() => void link()}>
            {tx({ ru: "Привязать Telegram", en: "Link Telegram", kk: "Telegram-ды байланыстыру" })}
          </button>
          {url ? (
            <div className="mt-3">
              <p className="text-xs text-faint">{tx({ ru: "Откройте бота и нажмите Start. Ссылка живёт 15 минут. Пароль туда не вводите.", en: "Open the bot and tap Start. The link expires in 15 minutes. Do not enter your password there.", kk: "Ботты ашып, Start түймесін басыңыз. Сілтеме 15 минут жарамды. Құпиясөзді ол жерге енгізбеңіз." })}</p>
              <input readOnly className="field mt-2 font-mono text-xs" value={url} aria-label={tx({ ru: "Ссылка на бота", en: "Bot link", kk: "Бот сілтемесі" })} onFocus={(event) => event.currentTarget.select()} />
              <div className="mt-2 flex flex-wrap gap-2">
                <a href={url} target="_blank" rel="noreferrer" className="press inline-flex h-10 items-center rounded-xl bg-accent px-3 text-sm font-medium text-accent-fg">
                  {tx({ ru: "Открыть бота", en: "Open bot", kk: "Ботты ашу" })}
                </a>
                <button
                  type="button"
                  className="press h-10 rounded-xl border border-line px-3 text-sm"
                  onClick={() => {
                    navigator.clipboard.writeText(url).then(
                      () => toast(tx({ ru: "Ссылка скопирована", en: "Link copied", kk: "Сілтеме көшірілді" })),
                      () => toast(url),
                    );
                  }}
                >
                  {tx({ ru: "Копировать", en: "Copy", kk: "Көшіру" })}
                </button>
              </div>
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}
