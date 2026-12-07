import * as Dialog from "@radix-ui/react-dialog";
import { Search, X } from "lucide-react";
import { useEffect, useState } from "react";
import { pushBackLayer } from "@/lib/app-back";
import { useLang, useTx } from "@/lib/lang";
import { searchCircleRoom } from "@/lib/social/global-search";
import type { RoomSearchHit } from "@/lib/social/global-search.server";

export function CircleRoomSearch({ roomId, loaded, onMessage }: {
  roomId: string;
  loaded: ReadonlySet<string>;
  onMessage: (id: string) => void;
}) {
  const lang = useLang();
  const tx = useTx();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [result, setResult] = useState<{ room: string; query: string; rows?: RoomSearchHit[] }>();
  const query = input.trim();
  const current = result?.query === query && result.room === roomId ? result : undefined;
  const title = tx({ ru: "Поиск в диалоге", en: "Search this chat", kk: "Чаттан іздеу" });
  const close = () => { setOpen(false); setInput(""); setResult(undefined); };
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
        <Dialog.Content onEscapeKeyDown={(event) => { event.stopPropagation(); }} className="vv-sheet fixed inset-x-0 bottom-0 z-[111] mx-auto flex max-h-[75dvh] w-full max-w-lg flex-col gap-2 p-4 sm:bottom-auto sm:top-[12vh]">
          <div className="flex items-center justify-between">
            <Dialog.Title className="text-base font-semibold">{title}</Dialog.Title>
            <Dialog.Close className="press grid size-11 place-items-center rounded-xl hover:bg-subtle" aria-label={tx({ ru: "Закрыть", en: "Close", kk: "Жабу" })}><X className="size-4" aria-hidden="true" /></Dialog.Close>
          </div>
          <Dialog.Description className="text-xs text-muted">{tx({ ru: "Поиск по последним 1000 видимым сообщениям.", en: "Search the last 1,000 visible messages.", kk: "Соңғы 1000 көрінетін хабарламадан іздеу." })}</Dialog.Description>
          <input type="search" className="field min-h-11 text-base" aria-label={title} value={input} maxLength={120}
            onChange={(event) => { setResult(undefined); setInput(event.target.value); }} />
          <p role="status" className="text-sm text-muted">{query.length < 2
            ? tx({ ru: "Введите хотя бы два символа.", en: "Enter at least two characters.", kk: "Кемінде екі таңба енгізіңіз." })
            : !current ? tx({ ru: "Ищем…", en: "Searching…", kk: "Ізделуде…" })
            : !current.rows ? tx({ ru: "Поиск недоступен.", en: "Search is unavailable.", kk: "Іздеу қолжетімсіз." })
            : !current.rows.length ? tx({ ru: "Ничего не найдено.", en: "No matches found.", kk: "Ештеңе табылмады." }) : null}</p>
          {current?.rows?.length ? <ul className="grid min-h-0 gap-2 overflow-y-auto">
            {current.rows.map((hit) => {
              const description = <><time className="block text-xs text-muted" dateTime={hit.at}>{new Date(hit.at).toLocaleString({ ru: "ru-RU", en: "en-GB", kk: "kk-KZ" }[lang])}</time><span className="block whitespace-pre-wrap break-words" dir="auto">{hit.snippet}</span></>;
              return <li key={hit.messageId} className="rounded-xl border border-line text-sm">
                {loaded.has(hit.messageId) ? <button type="button" className="press block min-h-11 w-full rounded-xl p-2 text-left hover:bg-subtle" onClick={() => { close(); onMessage(hit.messageId); }}>{description}</button>
                  : <div className="p-2">{description}</div>}
              </li>;
            })}
          </ul> : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
