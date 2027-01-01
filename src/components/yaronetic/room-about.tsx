import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Lock, Play, X } from "lucide-react";
import { getBearerToken } from "@/lib/auth/client";
import { sizeLabel } from "@/components/yaronetic/upload-meter";
import { pushBackLayer } from "@/lib/app-back";
import { chatTarget } from "@/lib/chat-links";
import { useLang, useTx } from "@/lib/lang";
import { readRoomShelf } from "@/lib/social/circle-desk";
import type { DeskTab, ShelfItem } from "@/lib/social/circle-desk-core";
import { circleFilePath, circleSmallPath } from "@/lib/social/circle-upload";
import { isRoundNote, roundSeconds } from "@/lib/social/round-note";
import { threadDate } from "./circle-thread-view";

/** Everything that was sent into a chat, sorted, and its settings. Beside the chat on a wide screen, over it on a phone. */
export function RoomAbout({ roomId, group, saved, version, onMessage, onClose, children }: {
  roomId: string; group: boolean; saved: boolean; /** Changes when the chat does. */ version: string;
  onMessage: (id: string) => Promise<boolean>; onClose: () => void; children?: ReactNode;
}) {
  const tx = useTx();
  const lang = useLang();
  const [tab, setTab] = useState<DeskTab>("files");
  const [items, setItems] = useState<ShelfItem[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [lost, setLost] = useState(false);
  const turn = useRef(0);
  const load = useCallback(async (before: string | null) => {
    const mine = ++turn.current;
    setFailed(false);
    try {
      const page = await readRoomShelf({ data: { roomId, tab, before } });
      if (mine !== turn.current) return;
      setItems((now) => before && now ? [...now, ...page.items.filter((item) => !now.some((old) => old.id === item.id))] : page.items);
      setNext(page.next);
    } catch { if (mine === turn.current) setFailed(true); }
  }, [roomId, tab]);
  useEffect(() => { setItems(null); setNext(null); }, [tab, roomId]);
  useEffect(() => { void load(null); return () => { turn.current++; }; }, [load, version]);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    // Only the version that covers the chat takes the Back gesture.
    if (window.matchMedia("(min-width: 100rem)").matches) return;
    return pushBackLayer(() => closeRef.current());
  }, []);
  const tabs: [DeskTab, string][] = [
    ["files", tx({ ru: "Файлы", en: "Files", kk: "Файлдар" })], ["code", tx({ ru: "Код", en: "Code", kk: "Код" })],
    ["links", tx({ ru: "Ссылки", en: "Links", kk: "Сілтемелер" })], ["voice", tx({ ru: "Голосовые", en: "Voice", kk: "Дауыстық" })],
    ["media", tx({ ru: "Медиа", en: "Media", kk: "Медиа" })],
  ];
  async function go(item: ShelfItem) {
    setLost(false);
    const found = await onMessage(item.messageId);
    if (!found) { setLost(true); return; }
    if (!window.matchMedia("(min-width: 100rem)").matches) onClose();
  }
  const title = tx({ ru: "О чате и файлы", en: "Chat info and files", kk: "Чат және файлдар" });
  return <aside className="ms-about" aria-label={title}>
    <header><h3>{title}</h3><button type="button" className="press ms-icon" onClick={onClose} aria-label={tx({ ru: "Закрыть", en: "Close", kk: "Жабу" })}><X aria-hidden /></button></header>
    <div className="ms-about-body">
      <div className="ms-safe"><strong><Lock aria-hidden />{saved ? tx({ ru: "Видите только вы", en: "Only you can see it", kk: "Тек сіз көресіз" }) : tx({ ru: "Личная переписка", en: "Personal chat", kk: "Жеке хат алмасу" })}</strong>
        {saved ? tx({ ru: "Заметки и файлы для себя. Открываются на всех ваших устройствах.", en: "Notes and files for yourself, on all your devices.", kk: "Өзіңізге арналған жазбалар мен файлдар, барлық құрылғыда ашылады." })
          : group ? tx({ ru: "Сообщения и файлы открываются только участникам группы и передаются по защищённому соединению.", en: "Messages and files open only to the members and travel over a secure connection.", kk: "Хабарламалар мен файлдар тек қатысушыларға ашылады және қорғалған байланыспен жіберіледі." })
          : tx({ ru: "Её видите вы двое, сообщения идут по защищённому соединению. Они хранятся на сервере, поэтому открываются на всех устройствах, а ИИ-выжимка читает их только по вашей просьбе.", en: "The two of you see it, and messages travel over a secure connection. They are kept on the server, so they open on all devices; the AI digest reads them only when you ask.", kk: "Оны екеуіңіз көресіз, хабарламалар қорғалған байланыспен жүреді. Олар серверде сақталады, сондықтан барлық құрылғыда ашылады, ал ЖИ түйіні оларды тек сіз сұрағанда оқиды." })}
      </div>
      <div className="ms-chips" role="group" aria-label={title} data-no-swipe>{tabs.map(([id, label]) => <button key={id} type="button" className="press" aria-pressed={tab === id} onClick={() => setTab(id)}>{label}</button>)}</div>
      {lost ? <p role="alert" className="ms-hint">{tx({ ru: "Сообщение слишком старое, откройте его прокруткой.", en: "The message is too old. Scroll up to it.", kk: "Хабарлама тым ескі, оны жоғары айналдырып ашыңыз." })}</p> : null}
      {failed ? <p className="ms-hint">{tx({ ru: "Список не загрузился.", en: "The list did not load.", kk: "Тізім жүктелмеді." })} <button type="button" className="press ms-textbtn" onClick={() => void load(null)}>{tx({ ru: "Повторить", en: "Try again", kk: "Қайталау" })}</button></p>
        : !items ? <span className="ms-ghost"><i /><i /><i /></span>
        : !items.length ? <p className="ms-hint">{tx({ ru: "Здесь пока пусто.", en: "Nothing here yet.", kk: "Мұнда әзірге бос." })}</p>
        : tab === "media" ? <div className="ms-pics">{items.map((item) => <button key={item.id} type="button" className="press" onClick={() => void go(item)} aria-label={item.name}>
          <ShelfPicture item={item} />
        </button>)}</div>
        : <div className="ms-things">{items.map((item) => {
          const link = item.url ? chatTarget(item.url) : null;
          const text = <><b>{tab === "voice" ? tx({ ru: "Голосовое сообщение", en: "Voice message", kk: "Дауыстық хабарлама" }) : item.name}</b>
            <small className="ms-mono">{[item.from, item.size ? sizeLabel(item.size, lang) : "", threadDate(item.at, lang, "list")].filter(Boolean).join(" · ")}</small></>;
          return link ? <a key={item.id} className="press ms-thing" href={link.href} rel="noreferrer noopener nofollow">{text}</a>
            : <button key={item.id} type="button" className="press ms-thing" onClick={() => void go(item)}>{text}</button>;
        })}</div>}
      {next && items ? <p className="ms-hint"><button type="button" className="press ms-textbtn" onClick={() => void load(next)}>{tx({ ru: "Показать ещё", en: "Show more", kk: "Тағы көрсету" })}</button></p> : null}
      {children ? <div className="ms-manage">{children}</div> : null}
    </div>
  </aside>;
}

/** A small picture of a photo or of the first frame of a video. A round video message stays round here too. */
export function ShelfPicture({ item }: { item: ShelfItem }) {
  const [step, setStep] = useState(0);
  const image = item.mime?.startsWith("image/");
  const sources = [getBearerToken() ? "" : circleSmallPath(item.id), image ? circleFilePath(item.id) : ""].filter(Boolean);
  const src = sources[step];
  const round = isRoundNote(item.name, item.mime ?? "");
  const length = round ? roundSeconds(item.name) : 0;
  return <span className="ms-pic" data-round={round || undefined}>{src ? <img src={src} alt="" loading="lazy" decoding="async" onError={() => setStep((now) => now + 1)} /> : null}{image ? null : <Play aria-hidden />}{length ? <em>{Math.floor(length / 60)}:{String(length % 60).padStart(2, "0")}</em> : null}</span>;
}
