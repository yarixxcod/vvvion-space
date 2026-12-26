import { Eye } from "lucide-react";
import { useTx } from "@/lib/lang";

/** The eye on a file: look at it without opening the editor. */
export function ViewButton({ name, onClick, disabled }: { name: string; onClick: () => void; disabled?: boolean }) {
  const tx = useTx();
  return (
    <button type="button" className="press grid size-11 place-items-center rounded-xl text-muted disabled:opacity-40" disabled={disabled}
      aria-label={`${tx({ ru: "Посмотреть", en: "View", kk: "Қарау" })}: ${name}`} onClick={onClick}>
      <span className="grid size-8 place-items-center rounded-full border border-line bg-elev text-accent"><Eye className="size-4" aria-hidden /></span>
    </button>
  );
}
