import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { FileText, MessageCircle, Music2 } from "lucide-react";
import { chatFileTarget } from "@/lib/chat-links";
import { useLang, useTx } from "@/lib/lang";
import { openAlbum } from "@/lib/player/store";
import { readAllFiles, type AllTab } from "@/lib/social/circle-desk";
import type { AnyFile } from "@/lib/social/circle-desk-core";
import { circleFilePath } from "@/lib/social/circle-upload";
import { threadDate } from "./circle-thread-view";
import { ShelfPicture } from "./room-about";
import { sizeLabel } from "./upload-meter";
import { VoicePlayer } from "./voice-player";

const ChatFilePreview = lazy(() => import("./chat-file-preview"));

/** Everything people sent each other, from all chats at once: found by its name, opened here or in its place in the chat. */
export function AllFiles({ query, onMessage }: { query: string; onMessage: (roomId: string, messageId: string) => void }) {
  const tx = useTx();
  const lang = useLang();
  const [tab, setTab] = useState<AllTab>("media");
  const [items, setItems] = useState<AnyFile[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<AnyFile | null>(null);
  const turn = useRef(0);
  const load = useCallback(async (before: string | null) => {
    const mine = ++turn.current;
    setFailed(false);
    try {
      const page = await readAllFiles({ data: { tab, before, query } });
      if (mine !== turn.current) return;
      setItems((now) => (before && now ? [...now, ...page.items.filter((item) => !now.some((old) => old.id === item.id))] : page.items));
      setNext(page.next);
    } catch { if (mine === turn.current) setFailed(true); }
  }, [tab, query]);
  useEffect(() => { setItems(null); setNext(null); }, [tab]);
  useEffect(() => { const timer = window.setTimeout(() => void load(null), query ? 250 : 0); return () => { window.clearTimeout(timer); turn.current += 1; }; }, [load, query]);
  const roomOf = (item: AnyFile) => item.room || tx({ ru: "Избранное", en: "Saved", kk: "Таңдаулы" });
  const note = (item: AnyFile) => [roomOf(item), item.size ? sizeLabel(item.size, lang) : "", threadDate(item.at, lang, "list")].filter(Boolean).join(" · ");
  const toChat = (item: AnyFile) => <button type="button" className="press ms-icon" aria-label={`${tx({ ru: "Показать в чате", en: "Show in the chat", kk: "Чатта көрсету" })}: ${item.name}`} title={tx({ ru: "Показать в чате", en: "Show in the chat", kk: "Чатта көрсету" })} onClick={() => onMessage(item.roomId, item.messageId)}><MessageCircle aria-hidden /></button>;
  const target = open ? chatFileTarget(circleFilePath(open.id), window.location.origin) : null;
  return <div className="ms-all">
    <div className="ms-chips" role="group" aria-label={tx({ ru: "Какие файлы", en: "Which files", kk: "Қандай файлдар" })} data-no-swipe>
      {([["media", tx({ ru: "Фото и видео", en: "Photos and videos", kk: "Фото мен бейне" })], ["files", tx({ ru: "Документы", en: "Documents", kk: "Құжаттар" })], ["music", tx({ ru: "Музыка", en: "Music", kk: "Музыка" })], ["voice", tx({ ru: "Голосовые", en: "Voice", kk: "Дауыстық" })]] as const).map(([id, label]) =>
        <button key={id} type="button" className="press" aria-pressed={tab === id} onClick={() => setTab(id)}>{label}</button>)}
    </div>
    {failed ? <p className="ms-hint">{tx({ ru: "Список не загрузился.", en: "The list did not load.", kk: "Тізім жүктелмеді." })} <button type="button" className="press ms-textbtn" onClick={() => void load(null)}>{tx({ ru: "Повторить", en: "Try again", kk: "Қайталау" })}</button></p>
      : !items ? <span className="ms-ghost"><i /><i /><i /></span>
      : !items.length ? <div className="ms-hint"><strong>{query ? tx({ ru: "Ничего не нашлось", en: "Nothing found", kk: "Ештеңе табылмады" }) : tx({ ru: "Здесь пока пусто", en: "Nothing here yet", kk: "Мұнда әзірге бос" })}</strong>{query ? null : tx({ ru: "Всё, что вам пришлют в чатах и что отправите вы, соберётся здесь.", en: "Everything sent to you and by you in the chats gathers here.", kk: "Чаттарда келген және өзіңіз жіберген файлдар осында жиналады." })}</div>
      : tab === "media" ? <div className="ms-pics">{items.map((item) => <button key={item.id} type="button" className="press" onClick={() => setOpen(item)} aria-label={`${item.name}, ${roomOf(item)}`}><ShelfPicture item={item} /></button>)}</div>
      : <div className="ms-things">{items.map((item) => tab === "voice"
        ? <div key={item.id} className="ms-sound"><div><VoicePlayer src={circleFilePath(item.id)} name={item.name} bytes={item.size} surface="bubble" download={false} transcriptKey={item.id} /><small>{note(item)}</small></div>{toChat(item)}</div>
        : <div key={item.id} className="ms-file"><button type="button" className="press ms-thing" onClick={() => { if (tab === "music") { const songs = items.map((row) => ({ src: circleFilePath(row.id), name: row.name })); openAlbum(songs, items.indexOf(item)); } else setOpen(item); }}>
          {tab === "music" ? <Music2 aria-hidden /> : <FileText aria-hidden />}<span><b>{item.name}</b><small>{note(item)}</small></span></button>{toChat(item)}</div>)}</div>}
    {next && items ? <p className="ms-hint"><button type="button" className="press ms-textbtn" onClick={() => void load(next)}>{tx({ ru: "Показать ещё", en: "Show more", kk: "Тағы көрсету" })}</button></p> : null}
    {open && target ? <Suspense fallback={null}><ChatFilePreview file={target} label={open.name} onClose={() => setOpen(null)} /></Suspense> : null}
  </div>;
}
