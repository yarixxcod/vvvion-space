import { PageLoader } from "./page-loader";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ArrowLeft, Copy, Ellipsis, EyeOff, Flag, Forward, History, Pencil, Reply, Shield, ShieldOff, Trash2, UserMinus, Users, X } from "lucide-react";
import { toast } from "sonner";
import { pushBackLayer } from "@/lib/app-back";
import { copyText } from "@/lib/copy-text";
import { createCircleGroupInvite, revokeCircleGroupInvite } from "@/lib/social/circle-invite";
import { readUiLang, useTx } from "@/lib/lang";
import { localizeKnownUiError } from "@/lib/public-ui-error";
import { splitChat } from "@/lib/screen/mark";
import {
  changeCircleMessage, clearCircleHistory, forwardCircleMessage, getCircleGroup, listCircleBlocked,
  updateCircleContact, updateCircleGroup,
} from "@/lib/social/circle-management";
import { leaveRoom, listFriends, type Person, type RoomMessage, type RoomSummary } from "@/lib/social/messenger";

import { MessageAction, MessageActionMenu } from "./message-action-menu";

const iconButton = "press inline-grid size-10 shrink-0 place-items-center rounded-xl border border-line bg-elev text-muted hover:bg-subtle";
const control = "press flex min-h-11 items-center gap-2 rounded-xl border border-line px-3 text-sm hover:bg-subtle disabled:opacity-50";
type Change = () => void;

function Controls({ title, icon, open, onOpen, children, triggerLabel, triggerClass, triggerContent }: {
  title: string; icon: ReactNode; open: boolean; onOpen: (open: boolean) => void; children: ReactNode;
  triggerLabel?: string; triggerClass?: string; triggerContent?: ReactNode;
}) {
  const tx = useTx();
  useEffect(() => {
    if (open) return pushBackLayer(() => onOpen(false));
  }, [open, onOpen]);
  return (
    <Dialog.Root open={open} onOpenChange={onOpen}>
      <Dialog.Trigger type="button" className={triggerClass ?? iconButton} aria-label={triggerLabel ?? title} title={triggerLabel ?? title}>{icon}{triggerContent}</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="vv-sheet-scrim fixed inset-0 z-[115]" />
        <Dialog.Content aria-describedby={undefined} className="vv-sheet fixed bottom-0 left-1/2 z-[116] max-h-[85dvh] w-full max-w-md -translate-x-1/2 overflow-y-auto px-4 pt-3 sm:bottom-auto sm:top-1/2 sm:-translate-y-1/2">
          <div className="mb-3 flex items-center justify-between gap-2">
            <Dialog.Title className="text-base font-semibold">{title}</Dialog.Title>
            <Dialog.Close type="button" className={iconButton} aria-label={tx({ ru: "Закрыть", en: "Close", kk: "Жабу" })}><X className="size-4" /></Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function showError(error: unknown, fallback: string) {
  const lang = readUiLang();
  toast.error(localizeKnownUiError(error, lang)
    ?? (lang === "ru" && error instanceof Error && error.message ? error.message : fallback));
}

export function CircleContacts({ peerId, peerName, onChanged, historyAction, showLabel = false }: {
  peerId?: string; peerName?: string; onChanged: Change; historyAction?: ReactNode; showLabel?: boolean;
}) {
  const tx = useTx();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [blocked, setBlocked] = useState<Person[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [confirm, setConfirm] = useState<"remove" | "block" | null>(null);
  const confirmTitle = useId();
  const confirmCancel = useRef<HTMLButtonElement>(null);
  const removeAction = useRef<HTMLButtonElement>(null);
  const blockAction = useRef<HTMLButtonElement>(null);
  const inFlight = useRef(false);
  const loadToken = useRef(0);
  const failed = tx({ ru: "Действие не выполнено", en: "Could not complete the action", kk: "Әрекет орындалмады" });
  const title = peerId
    ? (peerName || tx({ ru: "Управление контактом", en: "Manage contact", kk: "Контактіні басқару" }))
    : tx({ ru: "Заблокированные", en: "Blocked people", kk: "Бұғатталғандар" });
  const triggerLabel = peerName
    ? tx({ ru: `Действия: ${peerName}`, en: `Actions: ${peerName}`, kk: `Әрекеттер: ${peerName}` }) : title;
  function loadBlocked() {
    const token = ++loadToken.current;
    setBlocked(null);
    setLoadFailed(false);
    void listCircleBlocked().then((list) => {
      if (token === loadToken.current) setBlocked(list);
    }).catch((error) => {
      if (token !== loadToken.current) return;
      setLoadFailed(true);
      showError(error, failed);
    });
  }
  function opened(next: boolean) {
    setOpen(next);
    setConfirm(null);
    if (!next) loadToken.current++;
    if (next && !peerId) loadBlocked();
  }
  useEffect(() => {
    if (confirm) confirmCancel.current?.focus();
  }, [confirm]);

  async function change(personId: string, action: "remove" | "block" | "unblock") {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      await updateCircleContact({ data: { personId, action } });
      if (action === "unblock") setBlocked((list) => list?.filter((person) => person.id !== personId) ?? null);
      else {
        setConfirm(null);
        setOpen(false);
      }
      onChanged();
      window.dispatchEvent(new Event("vv-circle-contacts-updated"));
      toast.success(action === "block"
        ? tx({ ru: "Контакт заблокирован", en: "Contact blocked", kk: "Контакт бұғатталды" })
        : action === "remove"
          ? tx({ ru: "Контакт удалён из друзей", en: "Friend removed", kk: "Контакт достар тізімінен өшірілді" })
          : tx({ ru: "Контакт разблокирован", en: "Contact unblocked", kk: "Контакт бұғаттан шығарылды" }));
    } catch (error) { showError(error, failed); }
    finally { inFlight.current = false; setBusy(false); }
  }

  const isBlock = confirm === "block";
  return (
    <Controls title={title} triggerLabel={triggerLabel}
      triggerClass={showLabel ? "press inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-xl border border-line px-2.5 text-xs text-muted hover:bg-subtle" : iconButton + " min-h-11"}
      triggerContent={showLabel ? <span className="truncate">{title}</span> : null}
      icon={peerName ? <Ellipsis className="size-4 shrink-0" aria-hidden /> : <Shield className="size-4 shrink-0" aria-hidden />}
      open={open} onOpen={opened}>
      {peerId ? (
        <div className="grid gap-2">
          <div hidden={Boolean(confirm)}>
            <div className="grid gap-2">
              <button type="button" ref={removeAction} className={control} onClick={() => setConfirm("remove")}><UserMinus className="size-4" aria-hidden />{tx({ ru: "Удалить из друзей", en: "Remove friend", kk: "Достар тізімінен өшіру" })}</button>
              <button type="button" ref={blockAction} className={control + " text-danger"} onClick={() => setConfirm("block")}><ShieldOff className="size-4" aria-hidden />{tx({ ru: "Заблокировать", en: "Block", kk: "Бұғаттау" })}</button>
              {historyAction}
            </div>
          </div>
          {confirm ? (
            <div role="group" aria-labelledby={confirmTitle} className="rounded-2xl border border-line bg-bg p-3">
              <h3 id={confirmTitle} className="text-sm font-semibold">{isBlock
                ? tx({ ru: "Заблокировать контакт?", en: "Block this contact?", kk: "Контактіні бұғаттайсыз ба?" })
                : tx({ ru: "Удалить из друзей?", en: "Remove this friend?", kk: "Достар тізімінен өшіресіз бе?" })}
              </h3>
              <p className="mt-1 text-sm text-muted">{isBlock
                ? tx({ ru: "Дружба и заявки будут удалены. Снять блокировку можно в списке «Заблокированные».", en: "Friendship and requests will be removed. You can undo the block in Blocked people.", kk: "Достық пен сұраулар жойылады. Бұғатты «Бұғатталғандар» бөлімінен ала аласыз." })
                : tx({ ru: "История переписки сохранится. Чтобы снова писать друг другу, понадобится новая заявка в друзья.", en: "Chat history stays. To message each other again, send a new friend request.", kk: "Чат тарихы сақталады. Қайта хабарласу үшін жаңа достық сұрауы қажет." })}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button ref={confirmCancel} type="button" className={control} disabled={busy} onClick={() => {
                  setConfirm(null);
                  const trigger = isBlock ? blockAction : removeAction;
                  requestAnimationFrame(() => trigger.current?.focus());
                }}>{tx({ ru: "Отмена", en: "Cancel", kk: "Бас тарту" })}</button>
                <button type="button" className={control + " border-danger/30 text-danger"} disabled={busy}
                  onClick={() => void change(peerId, confirm)}>{isBlock
                    ? tx({ ru: "Да, заблокировать", en: "Yes, block", kk: "Иә, бұғаттау" })
                    : tx({ ru: "Да, удалить", en: "Yes, remove", kk: "Иә, өшіру" })}
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : loadFailed ? (
        <div className="grid gap-2">
          <p role="status" className="text-sm text-muted">{tx({ ru: "Не удалось загрузить список", en: "Could not load the list", kk: "Тізім жүктелмеді" })}</p>
          <button type="button" className={control} onClick={loadBlocked}>{tx({ ru: "Повторить", en: "Retry", kk: "Қайталау" })}</button>
        </div>
      ) : blocked === null ? (
        <PageLoader compact />
      ) : blocked.length ? (
        <ul className="grid gap-2">
          {blocked.map((person) => <li key={person.id} className="flex items-center justify-between gap-2 rounded-2xl border border-line bg-bg p-2">
            <span className="min-w-0 break-words text-sm">{person.name}</span>
            <button type="button" className={control} disabled={busy} onClick={() => void change(person.id, "unblock")}>{tx({ ru: "Разблокировать", en: "Unblock", kk: "Бұғаттан шығару" })}</button>
          </li>)}
        </ul>
      ) : <p className="text-sm text-muted">{tx({ ru: "Никто не заблокирован", en: "No blocked people", kk: "Бұғатталғандар жоқ" })}</p>}
    </Controls>
  );
}

export function CircleClearHistory({ roomId, onCleared, inline = false }: { roomId: string; onCleared: Change; inline?: boolean }) {
  const tx = useTx();
  const [busy, setBusy] = useState(false);
  const title = tx({ ru: "Очистить свою историю", en: "Clear my history", kk: "Өз тарихымды тазалау" });
  async function clear() {
    if (busy || !window.confirm(tx({
      ru: "Скрыть все текущие сообщения только у себя? Другие участники сохранят историю.",
      en: "Hide all current messages for you only? Other participants keep their history.",
      kk: "Барлық ағымдағы хабарламаларды тек өзіңіз үшін жасырасыз ба? Басқа қатысушылардың тарихы сақталады.",
    }))) return;
    setBusy(true);
    try { await clearCircleHistory({ data: roomId }); onCleared(); }
    catch (error) { showError(error, tx({ ru: "Не удалось очистить историю", en: "Could not clear history", kk: "Тарихты тазалау мүмкін болмады" })); }
    finally { setBusy(false); }
  }
  return <button type="button" className={inline ? control : iconButton + " disabled:opacity-50"} aria-label={title} title={title} disabled={busy}
    onClick={() => void clear()}><History className="size-4" aria-hidden />{inline ? title : null}</button>;
}

export function CircleGroupActions({ roomId, onChanged, onLeave, historyAction }: { roomId: string; onChanged: Change; onLeave: Change; historyAction?: ReactNode }) {
  const tx = useTx();
  const [open, setOpen] = useState(false);
  const [group, setGroup] = useState<Awaited<ReturnType<typeof getCircleGroup>> | null>(null);
  const [friends, setFriends] = useState<Person[]>([]);
  const [title, setTitle] = useState("");
  const [invite, setInvite] = useState("");
  const [inviteUrl, setInviteUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const failed = tx({ ru: "Не удалось изменить группу", en: "Could not change the group", kk: "Топты өзгерту мүмкін болмады" });
  async function load() {
    const data = await getCircleGroup({ data: roomId });
    setGroup(data);
    setTitle(data.title);
    setInvite("");
    if (data.ownerId === data.viewerId) setFriends(await listFriends());
  }
  function opened(next: boolean) {
    setOpen(next);
    setInviteUrl("");
    if (next) {
      setGroup(null);
      void load().catch((error) => showError(error, failed));
    }
  }
  async function change(data: { action: "rename"; title: string } | { action: "remove" | "transfer" | "add"; personId: string }) {
    if (busy) return;
    if (data.action === "transfer" && !window.confirm(tx({ ru: "Передать управление группой?", en: "Transfer group ownership?", kk: "Топты басқаруды бересіз бе?" }))) return;
    if (data.action === "remove" && !window.confirm(tx({ ru: "Удалить участника из группы?", en: "Remove this group member?", kk: "Қатысушыны топтан шығарасыз ба?" }))) return;
    setBusy(true);
    try {
      await updateCircleGroup({ data: { roomId, ...data } });
      onChanged();
      try { await load(); } catch (error) { showError(error, failed); }
    } catch (error) { showError(error, failed); }
    finally { setBusy(false); }
  }
  async function inviteLink() {
    if (busy || !invite) return;
    setBusy(true);
    try {
      const { token } = await createCircleGroupInvite({ data: { roomId, recipientId: invite } });
      const url = new URL("/", window.location.origin);
      url.hash = "circle-invite=" + token;
      setInviteUrl(url.href);
    } catch (error) { showError(error, failed); }
    finally { setBusy(false); }
  }
  async function revokeLink() {
    if (busy || !window.confirm(tx({
      ru: "Отозвать действующую ссылку приглашения?",
      en: "Revoke the active invite link?",
      kk: "Белсенді шақыру сілтемесінің күшін жоясыз ба?",
    }))) return;
    setBusy(true);
    try {
      await revokeCircleGroupInvite({ data: roomId });
      setInviteUrl("");
      toast.success(tx({ ru: "Ссылка отозвана", en: "Invite revoked", kk: "Шақырудың күші жойылды" }));
    } catch (error) { showError(error, failed); }
    finally { setBusy(false); }
  }
  async function leave() {
    if (busy || !window.confirm(tx({ ru: "Покинуть группу? Чтобы вернуться, понадобится приглашение.", en: "Leave this group? You will need an invitation to return.", kk: "Топтан шығасыз ба? Қайту үшін шақыру қажет." }))) return;
    setBusy(true);
    try {
      await leaveRoom({ data: roomId });
      setOpen(false);
      onLeave();
    } catch (error) { showError(error, failed); }
    finally { setBusy(false); }
  }
  const owner = group && group.ownerId === group.viewerId;
  const notMembers = friends.filter(({ id }) => !group?.members.some((member) => member.id === id));
  return (
    <Controls title={tx({ ru: "Участники группы", en: "Group members", kk: "Топ мүшелері" })}
      icon={<Users className="size-4" />} open={open} onOpen={opened}>
      {group ? <div className="grid gap-3">
        {owner && <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); void change({ action: "rename", title }); }}>
          <input className="field min-w-0 flex-1" value={title} maxLength={48} onChange={(event) => setTitle(event.target.value)}
            aria-label={tx({ ru: "Название группы", en: "Group name", kk: "Топ атауы" })} />
          <button type="submit" className={control} disabled={busy || !title.trim() || title.trim() === group.title}>{tx({ ru: "Сохранить", en: "Save", kk: "Сақтау" })}</button>
        </form>}
        <ul className="grid gap-1.5">
          {group.members.map((member) => <li key={member.id} className="grid gap-1 rounded-xl border border-line p-2">
            <span className="min-w-0 break-words text-sm">{member.name}{member.id === group.ownerId ? ` · ${tx({ ru: "Владелец", en: "Owner", kk: "Иесі" })}` : ""}</span>
            {owner && member.id !== group.viewerId && <div className="flex flex-wrap gap-1.5">
              <button type="button" className={control} disabled={busy} onClick={() => void change({ action: "transfer", personId: member.id })}>{tx({ ru: "Передать права", en: "Transfer ownership", kk: "Иелік құқығын беру" })}</button>
              <button type="button" className={control + " text-danger"} disabled={busy} onClick={() => void change({ action: "remove", personId: member.id })}>{tx({ ru: "Удалить", en: "Remove", kk: "Өшіру" })}</button>
            </div>}
          </li>)}
        </ul>
        {owner && notMembers.length > 0 && group.members.length < 12 && <form className="flex flex-wrap gap-2" onSubmit={(event) => { event.preventDefault(); if (invite) void change({ action: "add", personId: invite }); }}>
          <select className="field min-w-0 flex-1" value={invite} onChange={(event) => setInvite(event.target.value)}
            aria-label={tx({ ru: "Выбрать друга", en: "Choose a friend", kk: "Досты таңдаңыз" })}>
            <option value="">{tx({ ru: "Выбрать друга", en: "Choose a friend", kk: "Досты таңдаңыз" })}</option>
            {notMembers.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </select>
          <button type="submit" className={control} disabled={busy || !invite}>{tx({ ru: "Добавить", en: "Add", kk: "Қосу" })}</button>
          <button type="button" className={control} disabled={busy || !invite} onClick={() => void inviteLink()}>{tx({ ru: "Создать ссылку", en: "Create link", kk: "Сілтеме жасау" })}</button>
          <p className="basis-full text-xs text-muted">{tx({
            ru: "Ссылка только для выбранного друга, на 24 часа и один вход. Новая ссылка отменяет предыдущую.",
            en: "Only the selected friend can join. The link works once within 24 hours. A new link replaces the previous one.",
            kk: "Сілтеме тек таңдалған досқа арналған, 24 сағат ішінде бір рет жарамды. Жаңа сілтеме алдыңғысын жарамсыз етеді.",
          })}</p>
        </form>}
        {owner && inviteUrl && <div className="flex flex-wrap gap-2">
          <input className="field min-w-0 flex-1" readOnly value={inviteUrl} onFocus={(event) => event.currentTarget.select()}
            aria-label={tx({ ru: "Ссылка приглашения", en: "Invite link", kk: "Шақыру сілтемесі" })} />
          <button type="button" className={control} onClick={() => void copyText(inviteUrl)}><Copy className="size-4" aria-hidden />{tx({ ru: "Копировать", en: "Copy", kk: "Көшіру" })}</button>
        </div>}
        {owner && <button type="button" className={control} disabled={busy} onClick={() => void revokeLink()}>{tx({ ru: "Отозвать ссылку", en: "Revoke invite link", kk: "Сілтеменің күшін жою" })}</button>}
        {historyAction}
        <button type="button" className={control + " text-danger"} disabled={busy} onClick={() => void leave()}>{tx({ ru: "Покинуть группу", en: "Leave group", kk: "Топтан шығу" })}</button>
      </div> : <PageLoader compact />}
    </Controls>
  );
}

export type CircleMessageChange = { action: "edit" | "delete" | "hide"; id: string; body?: string };

export function CircleMessageActions({ roomId, message, otherRooms, onChanged, onQuote, onReport, body, footer, top, quiet, disabled, canQuote }: {
  roomId: string; message: RoomMessage; otherRooms: RoomSummary[]; onChanged: (change?: CircleMessageChange) => void;
  onQuote: (message: RoomMessage) => void;
  onReport?: () => void;
  body: ReactNode; footer?: ReactNode; disabled?: boolean; canQuote?: boolean;
  /** Shown above the actions. */ top?: ReactNode; /** The menu button stays beside the bubble and shows up on hover. */ quiet?: boolean;
}) {
  const tx = useTx();
  const [mode, setMode] = useState<"edit" | "forward" | null>(null);
  const [draft, setDraft] = useState("");
  const [target, setTarget] = useState("");
  const [busy, setBusy] = useState(false);
  const formId = useId();
  const failed = tx({ ru: "Действие не выполнено", en: "Could not complete the action", kk: "Әрекет орындалмады" });
  const parsed = splitChat(message.body);
  const plain = parsed.text;
  const editable = Boolean(message.mine && plain && !parsed.books.length && !parsed.posts.length && !parsed.mega.length && !parsed.screen.length);
  const destinations = otherRooms.filter(({ id }) => id !== roomId);
  function opened(next: boolean) {
    if (next) { setMode(null); setDraft(message.body); setTarget(""); }
  }
  async function action(kind: "edit" | "delete" | "hide" | "forward", close: () => void) {
    if (busy) return;
    if (kind === "delete" && !window.confirm(tx({ ru: "Удалить сообщение у всех?", en: "Delete this message for everyone?", kk: "Хабарламаны барлығы үшін өшіресіз бе?" }))) return;
    setBusy(true);
    try {
      if (kind === "forward") {
        await forwardCircleMessage({ data: { roomId, messageId: message.id, toRoomId: target } });
        toast.success(tx({ ru: "Текст переслан", en: "Text forwarded", kk: "Мәтін жіберілді" }));
      } else {
        await changeCircleMessage({ data: { roomId, messageId: message.id, action: kind, body: kind === "edit" ? draft : undefined } });
      }
      close();
      onChanged(kind === "forward" ? undefined : { action: kind, id: message.id, body: kind === "edit" ? draft.trim() : undefined });
    } catch (error) { showError(error, failed); }
    finally { setBusy(false); }
  }
  return (
    <MessageActionMenu quiet={quiet} body={body} footer={footer} disabled={disabled} align={message.mine ? "end" : "start"} onOpenChange={opened}>
      {close => mode ? <form className="grid gap-2 p-1" onSubmit={(event) => { event.preventDefault(); void action(mode, close); }}>
        {mode === "edit" ? <>
          <label htmlFor={formId} className="text-sm font-medium">{tx({ ru: "Текст сообщения", en: "Message text", kk: "Хабарлама мәтіні" })}</label>
          <textarea id={formId} className="field min-h-24" value={draft} maxLength={4000} onChange={(event) => setDraft(event.target.value)} />
        </> : <>
          <label htmlFor={formId} className="text-sm font-medium">{tx({ ru: "Куда переслать текст", en: "Where to forward the text", kk: "Мәтінді қайда жіберу керек" })}</label>
          <p className="text-xs text-muted">{tx({ ru: "Вложения, цитаты и карточки не пересылаются.", en: "Attachments, quotes and cards are not forwarded.", kk: "Тіркемелер, дәйексөздер және карталар жіберілмейді." })}</p>
          <select id={formId} className="field" value={target} onChange={(event) => setTarget(event.target.value)}>
            <option value="">{tx({ ru: "Выбрать диалог", en: "Choose a chat", kk: "Чатты таңдаңыз" })}</option>
            {destinations.map(({ id, title }) => <option key={id} value={id}>{title}</option>)}
          </select>
        </>}
        <button type="submit" className={control} disabled={busy || (mode === "edit" ? !draft.trim() || draft.trim() === message.body : !target)}>{mode === "edit" ? tx({ ru: "Сохранить", en: "Save", kk: "Сақтау" }) : tx({ ru: "Переслать текст", en: "Forward text", kk: "Мәтінді жіберу" })}</button>
        <MessageAction disabled={busy} onClick={() => setMode(null)}><ArrowLeft aria-hidden />{tx({ ru: "Назад", en: "Back", kk: "Артқа" })}</MessageAction>
      </form> : <div className="grid">
        {top}
        {canQuote && <MessageAction onClick={() => { close(); onQuote(message); }}><Reply aria-hidden />{tx({ ru: "Ответить", en: "Reply", kk: "Жауап беру" })}</MessageAction>}
        {plain && <MessageAction onClick={() => void copyText(plain).then((done) => { if (done) close(); })}><Copy aria-hidden />{tx({ ru: "Копировать текст", en: "Copy text", kk: "Мәтінді көшіру" })}</MessageAction>}
        {plain && destinations.length > 0 && <MessageAction onClick={() => setMode("forward")}><Forward aria-hidden />{tx({ ru: "Переслать текст", en: "Forward text", kk: "Мәтінді жіберу" })}</MessageAction>}
        {editable && <MessageAction onClick={() => setMode("edit")}><Pencil aria-hidden />{tx({ ru: "Изменить", en: "Edit", kk: "Өзгерту" })}</MessageAction>}
        {onReport && <MessageAction onClick={() => { close(); onReport(); }}><Flag aria-hidden />{tx({ ru: "Пожаловаться", en: "Report", kk: "Шағымдану" })}</MessageAction>}
        <MessageAction disabled={busy} onClick={() => void action("hide", close)}><EyeOff aria-hidden />{tx({ ru: "Удалить у себя", en: "Remove for me", kk: "Өзім үшін өшіру" })}</MessageAction>
        {message.mine && <MessageAction danger disabled={busy} onClick={() => void action("delete", close)}><Trash2 aria-hidden />{tx({ ru: "Удалить у всех", en: "Delete for everyone", kk: "Барлығы үшін өшіру" })}</MessageAction>}
      </div>}
    </MessageActionMenu>
  );
}
