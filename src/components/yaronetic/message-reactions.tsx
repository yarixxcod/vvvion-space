import * as Popover from "@radix-ui/react-popover";
import { SmilePlus } from "lucide-react";
import { useEffect, useState } from "react";
import { useTx } from "@/lib/lang";
import { pushBackLayer } from "@/lib/app-back";
import { chatReactionIds, type ChatReaction } from "@/lib/ai/question-like";
import { cn } from "@/lib/utils";

const messageReactionOptions = chatReactionIds;
export type MessageReaction = ChatReaction;
export type MessageReactionView = { reaction: MessageReaction; count: number; selected?: boolean };

const labels = {
  heart: { emoji: "❤️", ru: "Лайк", en: "Like", kk: "Ұнайды" },
  thumbs: { emoji: "👍", ru: "Одобряю", en: "Thumbs up", kk: "Қолдаймын" },
  laugh: { emoji: "😂", ru: "Смешно", en: "Funny", kk: "Күлкілі" },
  sparkles: { emoji: "✨", ru: "Класс", en: "Great", kk: "Керемет" },
  wow: { emoji: "😮", ru: "Удивление", en: "Surprised", kk: "Таңғалдым" },
};

export function MessageReactions({ reactions = [], onToggle, disabled = false, align = "start", label, row = false }: {
  reactions?: readonly MessageReactionView[];
  onToggle?: (reaction: MessageReaction) => void;
  disabled?: boolean;
  align?: "start" | "end";
  label?: string;
  /** Only the choices, side by side: the head of a message menu. */
  row?: boolean;
}) {
  const tx = useTx();
  const [open, setOpen] = useState(false);
  const title = label ?? tx({ ru: "Выбрать реакцию", en: "Choose a reaction", kk: "Реакция таңдау" });
  useEffect(() => { if (open) return pushBackLayer(() => setOpen(false)); }, [open]);
  const choices = messageReactionOptions.map(reaction => <button key={reaction} type="button" disabled={disabled} aria-label={tx(labels[reaction])} title={tx(labels[reaction])} aria-pressed={reactions.some(row => row.reaction === reaction && row.selected)} className="press size-11 shrink-0 rounded-xl text-lg hover:bg-subtle aria-pressed:bg-accent/15" onClick={() => { setOpen(false); onToggle?.(reaction); }}>
              <span aria-hidden="true">{labels[reaction].emoji}</span>
            </button>);
  if (row) return <div role="group" aria-label={title} className="mb-1 flex justify-between border-b border-line pb-1">{choices}</div>;
  return <div className={cn("flex min-w-0 flex-wrap items-center gap-1", align === "end" && "justify-end")}>
    {messageReactionOptions.map(reaction => {
      const value = reactions.find(row => row.reaction === reaction);
      if (!value?.count) return null;
      return <span key={reaction} className={cn("inline-flex min-h-7 items-center gap-1 rounded-full border px-1.5 text-xs tabular-nums", value.selected ? "border-accent bg-accent/10" : "border-line bg-elev")}>
        <span aria-hidden="true">{labels[reaction].emoji}</span><span className="sr-only">{tx(labels[reaction])}: </span>{value.count}
      </span>;
    })}
    {onToggle ? <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger type="button" disabled={disabled} aria-label={title} title={title} className="press inline-grid size-11 shrink-0 place-items-center rounded-full text-muted hover:bg-subtle disabled:opacity-50">
        <SmilePlus className="size-4" aria-hidden="true" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content side="top" sideOffset={5} align={align} collisionPadding={8} aria-label={title} className="z-[120] flex max-w-[calc(100vw-1rem)] flex-wrap items-center rounded-2xl border border-line bg-elev p-1 text-fg shadow-[var(--shadow)]" onEscapeKeyDown={event => event.stopPropagation()}>
          {choices}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root> : null}
  </div>;
}
