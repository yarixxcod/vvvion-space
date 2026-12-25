import { useRef, useState } from "react";
import { toast } from "sonner";
import { useTx } from "@/lib/lang";
import type { CircleReactionCount } from "@/lib/social/circle-reactions";
import { setRoomReaction } from "@/lib/social/messenger";
import { MessageReactions, type MessageReaction } from "./message-reactions";

export function CircleMessageReactions({ roomId, messageId, counts, likes, liked, own, canWrite, heartPending, onHeart, onCommit, row }: {
  roomId: string;
  messageId: string;
  counts: CircleReactionCount[];
  likes?: number;
  liked?: boolean;
  own: boolean;
  row?: boolean;
  canWrite: boolean;
  heartPending: boolean;
  onHeart: () => void;
  onCommit: (rows: CircleReactionCount[]) => void;
}) {
  const tx = useTx();
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  async function toggle(reaction: MessageReaction) {
    if (busy.current || heartPending || !canWrite) return;
    if (reaction === "heart") { onHeart(); return; }
    busy.current = true;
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
  return <MessageReactions row={row} align={own ? "end" : "start"} disabled={pending || heartPending}
    reactions={[{ reaction: "heart", count: likes ?? 0, selected: liked }, ...counts.map(({ reaction, count, mine }) => ({ reaction, count, selected: mine }))]}
    onToggle={canWrite ? (reaction) => void toggle(reaction) : undefined} />;
}
