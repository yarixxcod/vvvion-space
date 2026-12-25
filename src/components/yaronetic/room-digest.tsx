import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ArrowUp, Sparkles, X } from "lucide-react";
import { pushBackLayer } from "@/lib/app-back";
import { copyText } from "@/lib/copy-text";
import { useLang, useTx } from "@/lib/lang";
import { askCircleRoom } from "@/lib/social/circle-desk";

function bold(line: string): ReactNode[] {
  return line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, index) => part.startsWith("**") ? <b key={index}>{part.slice(2, -2)}</b>
    : part.startsWith("`") && part.length > 2 ? <code key={index} className="ms-mono">{part.slice(1, -1)}</code> : part);
}

/** The few marks a digest may use: bullets, bold, code. */
export function DigestText({ text }: { text: string }) {
  const lines = text.split("\n").map((line) => line.trim()).filter(Boolean);
  const blocks: { list: boolean; lines: string[] }[] = [];
  for (const line of lines) {
    const item = /^(?:[-*•]|\d+[.)])\s+(.*)$/.exec(line);
    const last = blocks.at(-1);
    if (item && last?.list) last.lines.push(item[1]!);
    else blocks.push({ list: Boolean(item), lines: [item ? item[1]! : line.replace(/^#+\s*/, "")] });
  }
  return <>{blocks.map((block, index) => block.list
    ? <ul key={index}>{block.lines.map((line, at) => <li key={at}><span>{bold(line)}</span></li>)}</ul>
    : <p key={index}>{bold(block.lines[0]!)}</p>)}</>;
}

/** A digest of the conversation and answers about it. The other people do not see it until it is sent. */
export function RoomDigest({ roomId, question, canSend, onSend, onClose }: {
  roomId: string; /** Asked in the message field; empty for the digest. */ question: string;
  canSend: boolean; onSend: (text: string) => void; onClose: () => void;
}) {
  const tx = useTx();
  const lang = useLang();
  const [asked, setAsked] = useState(question);
  const [draft, setDraft] = useState("");
  const [answer, setAnswer] = useState<{ text: string; model: string } | null>(null);
  const [problem, setProblem] = useState("");
  const run = useRef(0);
  const ask = useCallback(async (text: string) => {
    const turn = ++run.current;
    setAsked(text);
    setAnswer(null);
    setProblem("");
    try {
      const next = await askCircleRoom({ data: { roomId, question: text, lang } });
      if (turn === run.current) setAnswer(next);
    } catch (error) {
      if (turn !== run.current) return;
      const known = lang === "ru" && error instanceof Error && /^[А-ЯЁ]/.test(error.message) ? error.message : "";
      setProblem(known || tx({ ru: "Модель не ответила. Попробуйте ещё раз.", en: "The model did not answer. Try again.", kk: "Модель жауап бермеді. Қайталап көріңіз." }));
    }
    // `tx` follows `lang`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, lang]);
  useEffect(() => { void ask(question); return () => { run.current++; }; }, [ask, question]);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => pushBackLayer(() => closeRef.current()), []);
  function submit(event: FormEvent) {
    event.preventDefault();
    const text = draft.trim();
    if (!text) return;
    setDraft("");
    void ask(text);
  }
  const title = asked ? tx({ ru: "Вопрос о переписке", en: "Question about the chat", kk: "Чат туралы сұрақ" }) : tx({ ru: "AI-выжимка диалога", en: "AI digest of the chat", kk: "Чаттың AI түйіні" });
  return <Dialog.Root open onOpenChange={(open) => { if (!open) onClose(); }}>
    <Dialog.Portal>
      <Dialog.Overlay className="vv-sheet-scrim fixed inset-0 z-[115]" />
      <Dialog.Content aria-describedby={undefined} onEscapeKeyDown={(event) => event.stopPropagation()} className="ms-sheet vv-sheet fixed inset-x-0 bottom-0 z-[116] mx-auto max-h-[82dvh] w-full max-w-md overflow-y-auto px-4 pt-3 sm:bottom-auto sm:top-1/2 sm:-translate-y-1/2">
        <div className="mb-3 flex items-center justify-between gap-2">
          <Dialog.Title className="flex items-center gap-2 text-base font-semibold text-accent"><Sparkles className="size-4" aria-hidden />{title}</Dialog.Title>
          <Dialog.Close className="press grid size-11 place-items-center rounded-xl text-muted hover:bg-subtle" aria-label={tx({ ru: "Закрыть", en: "Close", kk: "Жабу" })}><X className="size-4" aria-hidden /></Dialog.Close>
        </div>
        <div className="ms ms-ask" style={{ display: "grid", blockSize: "auto", containerType: "normal" }}>
          {asked ? <p className="text-muted">{asked}</p> : null}
          <div role="status" className="ms-ask">
            {answer ? <DigestText text={answer.text} /> : problem ? <p>{problem}</p> : <span className="ms-ghost" aria-label={tx({ ru: "Читаю переписку…", en: "Reading the chat…", kk: "Чатты оқып жатырмын…" })}><i /><i /><i /></span>}
          </div>
          {answer ? <div className="ms-acts">
            {canSend ? <button type="button" className="press" onClick={() => { onSend(answer.text); onClose(); }}>{tx({ ru: "Отправить в чат", en: "Send to the chat", kk: "Чатқа жіберу" })}</button> : null}
            <button type="button" className="press" onClick={() => void copyText(answer.text.replace(/\*\*/g, ""))}>{tx({ ru: "Копировать", en: "Copy", kk: "Көшіру" })}</button>
          </div> : problem ? <div className="ms-acts"><button type="button" className="press" onClick={() => void ask(asked)}>{tx({ ru: "Повторить", en: "Try again", kk: "Қайталау" })}</button></div> : null}
          <form onSubmit={submit}>
            <span className="ms-field"><textarea rows={1} value={draft} maxLength={1500} onChange={(event) => setDraft(event.target.value)}
              aria-label={tx({ ru: "Спросить о переписке", en: "Ask about the chat", kk: "Чат туралы сұрау" })} placeholder={tx({ ru: "Спросить о переписке", en: "Ask about the chat", kk: "Чат туралы сұрау" })}
              onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) submit(event); }} /></span>
            <button type="submit" className="press ms-send" disabled={!draft.trim()} aria-label={tx({ ru: "Спросить", en: "Ask", kk: "Сұрау" })}><ArrowUp aria-hidden /></button>
          </form>
          <small>{tx({ ru: "Ответ видите только вы. Последние сообщения переписки отправляются модели, чтобы она ответила.", en: "Only you see the answer. The latest messages are sent to the model so it can reply.", kk: "Жауапты тек сіз көресіз. Модель жауап беруі үшін соңғы хабарламалар оған жіберіледі." })}{answer ? ` ${answer.model}.` : ""}</small>
        </div>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
