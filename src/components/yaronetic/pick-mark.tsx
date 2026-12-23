import { useTx } from "@/lib/lang";
import { cn } from "@/lib/utils";

/** Selection check in the corner of a file square. */
export function PickMark({ picked, onPick }: { picked: boolean; onPick: () => void }) {
  const tx = useTx();
  return <button type="button" aria-pressed={picked} className="press absolute top-0 left-0 z-[1] grid size-11 place-items-center"
    aria-label={picked ? tx({ ru: "Снять выбор", en: "Deselect", kk: "Таңдауды алып тастау" }) : tx({ ru: "Выбрать", en: "Select", kk: "Таңдау" })} onClick={onPick}>
    <span className={cn("grid size-6 place-items-center rounded-full border text-[11px] leading-none", picked ? "border-accent bg-accent text-accent-fg" : "border-line-strong bg-bg/80 text-transparent")}>✓</span>
  </button>;
}
