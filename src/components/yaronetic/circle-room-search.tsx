import * as Dialog from "@radix-ui/react-dialog";
import { Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { pushBackLayer } from "@/lib/app-back";
import { useLang, useTx } from "@/lib/lang";
import { searchCircleRoom } from "@/lib/social/global-search";
import type { RoomSearchHit } from "@/lib/social/global-search.server";

export function CircleRoomSearch({ roomId, loaded, onMessage }: {
  roomId: string;
  loaded: ReadonlySet<string>;
  onMessage: (id: string, signal: AbortSignal) => Promise<boolean>;
}) {
  const lang = useLang();
  const tx = useTx();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [result, setResult] = useState<{ room: string; query: string; rows?: RoomSearchHit[] }>();
  const opening = useRef<AbortController | null>(null);
  const restoreTriggerFocus = useRef(true);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [jumpError, setJumpError] = useState(false);
  const query = input.trim();
  const current = result?.query === query && result.room === roomId ? result : undefined;
  const title = tx({ ru: "Поиск в диалоге", en: "Search this chat", kk: "Чаттан іздеу" });
  const close = () => {
    opening.current?.abort();
    opening.current = null;
    setOpeningId(null);
    setJumpError(false);
    setOpen(false);
    setInput("");
    setResult(undefined);
  };
  useEffect(() => () => opening.current?.abort(), []);
  async function pick(id: string) {
    if (opening.current) return;
    const job = new AbortController();
    opening.current = job;
    setOpeningId(id);
    setJumpError(false);
    try {
      const found = await onMessage(id, job.signal);
      if (job.signal.aborted) return;
      if (found) { restoreTriggerFocus.current = false; close(); }
      else setJumpError(true);
    } catch {
      if (!job.signal.aborted) setJumpError(true);
    } finally {
      if (opening.current === job) { opening.current = null; setOpeningId(null); }
    }
  }
  useEffect(() => {
    if (open) return pushBackLayer(close);
  }, [open]);
  useEffect(() => {
    if (!open || query.length < 2) return;
    let live = true;
    const timer = window.setTimeout(() => {
      void searchCircleRoom({ data: { roomId, query } }).then(
        (rows) => { if (live) setResult({ room: roomId, query, rows }); },
        () => { if (live) setResult({ room: roomId, query }); },
      );
    }, 300);
    return () => { live = false; window.clearTimeout(timer); };
  }, [open, roomId, query]);

  return (
    <Dialog.Root open={open} onOpenChange={(value) => { if (value) setOpen(true); else close(); }}>
      <Dialog.Trigger aria-label={title} title={title} className="press grid size-11 shrink-0 place-items-center rounded-xl text-muted hover:bg-subtle">
        <Search className="size-4" aria-hidden="true" />
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[110] vv-sheet-scrim" />
        <Dialog.Content onEscapeKeyDown={(event) => { event.stopPropagation(); }}
          onCloseAutoFocus={(event) => {
            if (!restoreTriggerFocus.current) event.preventDefault();
            restoreTriggerFocus.current = true;
          }} className="vv-sheet fixed inset-x-0 bottom-0 z-[111] mx-auto flex max-h-[75dvh] w-full max-w-lg flex-col gap-2 p-4 sm:bottom-auto sm:top-[12vh]">
          <div className="flex items-center justify-between">
            <Dialog.Title className="text-base font-semibold">{title}</Dialog.Title>
            <Dialog.Close className="press grid size-11 place-items-center rounded-xl hover:bg-subtle" aria-label={tx({ ru: "Закрыть", en: "Close", kk: "Жабу" })}><X className="size-4" aria-hidden="true" /></Dialog.Close>
          </div>
          <Dialog.Description className="text-xs text-muted">{tx({ ru: "Поиск по последним 1000 видимым сообщениям.", en: "Search the last 1,000 visible messages.", kk: "Соңғы 1000 көрінетін хабарламадан іздеу." })}</Dialog.Description>
          <input type="search" className="field min-h-11 text-base" aria-label={title} value={input} maxLength={120} disabled={openingId !== null}
            onChange={(event) => { setJumpError(false); setResult(undefined); setInput(event.target.value); }} />
          <p role="status" className="text-sm text-muted">{query.length < 2
            ? tx({ ru: "Введите хотя бы два символа.", en: "Enter at least two characters.", kk: "Кемінде екі таңба енгізіңіз." })
            : !current ? tx({ ru: "Ищем…", en: "Searching…", kk: "Ізделуде…" })
            : !current.rows ? tx({ ru: "Поиск недоступен.", en: "Search is unavailable.", kk: "Іздеу қолжетімсіз." })
            : !current.rows.length ? tx({ ru: "Ничего не найдено.", en: "No matches found.", kk: "Ештеңе табылмады." }) : null}</p>
          {jumpError ? <p role="alert" className="text-sm text-danger">{tx({ ru: "Не удалось перейти к сообщению. Повторите или обновите поиск.", en: "Could not open the message. Retry or refresh the search.", kk: "Хабарламаға өту мүмкін болмады. Қайталаңыз немесе іздеуді жаңартыңыз." })}</p> : null}
          {current?.rows?.length ? <ul className="grid min-h-0 gap-2 overflow-y-auto">
            {current.rows.map((hit) => {
              const description = <><time className="block text-xs text-muted" dateTime={hit.at}>{new Date(hit.at).toLocaleString({ ru: "ru-RU", en: "en-GB", kk: "kk-KZ" }[lang])}</time><span className="block whitespace-pre-wrap break-words" dir="auto">{hit.snippet}</span></>;
              return <li key={hit.messageId} className="rounded-xl border border-line text-sm">
                <button type="button" disabled={openingId !== null} aria-busy={openingId === hit.messageId}
                  className="press block min-h-11 w-full rounded-xl p-2 text-left hover:bg-subtle disabled:opacity-70"
                  onClick={() => void pick(hit.messageId)}>
                  {description}
                  {!loaded.has(hit.messageId) || openingId === hit.messageId ? <span className="mt-1 block text-xs font-medium text-muted">
                    {openingId === hit.messageId
                      ? tx({ ru: "Загружаем историю…", en: "Loading history…", kk: "Тарих жүктелуде…" })
                      : tx({ ru: "Загрузить и перейти", en: "Load and open", kk: "Жүктеп ашу" })}
                  </span> : null}
                </button>
              </li>;
            })}
          </ul> : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
