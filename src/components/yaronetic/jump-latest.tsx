import { ArrowDown } from "lucide-react";
import { useTx } from "@/lib/lang";
import "./jump-to-latest.css";

/** Pixels from the end after which the way back is worth a button. */
export const JUMP_DISTANCE = 160;

/** Small round button at the edge, so the lines being read stay visible. Shared by AI chat and Circle. */
export function JumpLatest({ count = 0, fresh = false, onJump }: { count?: number; fresh?: boolean; onJump: (keyboard: boolean) => void }) {
  const tx = useTx();
  const label = tx({ ru: "К последнему", en: "Jump to latest", kk: "Соңғы хабарға" });
  const news = count ? tx({ ru: `Новых сообщений: ${count}`, en: `New messages: ${count}`, kk: `Жаңа хабарламалар: ${count}` }) : "";
  return <>
    <button type="button" className="vv-jump-latest" aria-label={news ? `${label}. ${news}` : label} title={label} onClick={(event) => onJump(event.detail === 0)}>
      <ArrowDown aria-hidden="true" />
      {count ? <span className="vv-jump-count" aria-hidden="true">{count > 99 ? "99+" : count}</span> : fresh ? <span className="vv-jump-dot" aria-hidden="true" /> : null}
    </button>
    <span className="sr-only" role="status">{news}</span>
  </>;
}
