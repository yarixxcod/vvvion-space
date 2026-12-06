import { useRef, useState } from "react";
import { SmilePlus } from "lucide-react";
import { toast } from "sonner";
import { useTx } from "@/lib/lang";
import { circleReactions, type CircleReaction, type CircleReactionCount } from "@/lib/social/circle-reactions";
import { setRoomReaction } from "@/lib/social/messenger";

const labels = {
  thumbs: { emoji: "👍", ru: "Нравится", en: "Thumbs up", kk: "Ұнайды" },
  laugh: { emoji: "😂", ru: "Смешно", en: "Funny", kk: "Күлкілі" },
  sparkles: { emoji: "✨", ru: "Класс", en: "Great", kk: "Керемет" },
  wow: { emoji: "😮", ru: "Удивление", en: "Surprised", kk: "Таңғалдым" },
};

export function CircleMessageReactions({ roomId, messageId, counts, own, onCommit }: {
  roomId: string;
  messageId: string;
  counts: CircleReactionCount[];
  own: boolean;
  onCommit: (rows: CircleReactionCount[]) => void;
}) {
  const tx = useTx();
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  const menu = useRef<HTMLDetailsElement>(null);
  function closeMenu() {
    if (!menu.current?.open) return;
    menu.current.open = false;
    menu.current.querySelector("summary")?.focus();
  }
  async function toggle(reaction: CircleReaction) {
    if (busy.current) return;
    busy.current = true;
    closeMenu();
    setPending(true);
    try {
      onCommit(await setRoomReaction({ data: {
        roomId, messageId, reaction, active: !counts.find((item) => item.reaction === reaction)?.mine,
      } }));
    } catch {
      toast.error(tx({ ru: "Реакция не сохранилась", en: "Reaction not saved", kk: "Реакция сақталмады" }));
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  return <div className="mt-0.5 flex max-w-full flex-wrap items-center gap-1" aria-busy={pending}>
    {circleReactions.map((reaction) => {
      const value = counts.find((row) => row.reaction === reaction);
      if (!value?.count) return null;
      const label = labels[reaction];
      return <button type="button" key={reaction} disabled={pending} aria-pressed={value.mine}
        aria-label={tx(label) + " · " + value.count}
        className={`press min-h-9 min-w-9 rounded-full border px-2 text-xs ${value.mine ? "border-accent bg-accent/10" : "border-line bg-elev"}`}
        onClick={() => void toggle(reaction)}>{label.emoji} <span className="tabular-nums">{value.count}</span></button>;
    })}
    <details ref={menu} className="relative" onKeyDown={(event) => {
      if (event.key === "Escape" && menu.current?.open) { event.stopPropagation(); closeMenu(); }
    }}>
      <summary aria-label={tx({ ru: "Добавить реакцию", en: "Add a reaction", kk: "Реакция қосу" })}
        className="press grid size-9 cursor-pointer list-none place-items-center rounded-full text-muted hover:bg-subtle [&::-webkit-details-marker]:hidden"
        onClick={(event) => { if (pending) event.preventDefault(); }}>
        <SmilePlus className="size-4" aria-hidden="true" />
      </summary>
      <div className={`absolute bottom-full z-20 mb-1 flex rounded-2xl border border-line bg-elev p-1 shadow-[var(--shadow)] ${own ? "end-0" : "start-0"}`}>
        {circleReactions.map((reaction) => {
          const label = labels[reaction];
          return <button key={reaction} type="button" disabled={pending} className="press size-11 rounded-xl text-lg hover:bg-subtle"
            aria-label={tx(label)} aria-pressed={counts.some((item) => item.reaction === reaction && item.mine)}
            onClick={() => void toggle(reaction)}>{label.emoji}</button>;
        })}
      </div>
    </details>
  </div>;
}
