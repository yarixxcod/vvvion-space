import { useState, type FormEvent } from "react";
import { Check } from "lucide-react";
import { HoldSheet } from "@/components/yaronetic/hold-sheet";
import { useTx } from "@/lib/lang";
import "./music-player.css";

/** The name of the open chat, changed from the plate at the top. */
export function RenameChat({ title, onSave, onClose }: { title: string; onSave: (title: string) => void; onClose: () => void }) {
  const tx = useTx();
  const [name, setName] = useState(title);
  const clean = name.trim();
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!clean) return;
    if (clean !== title) onSave(clean);
    onClose();
  }
  return <HoldSheet title={tx({ ru: "Название чата", en: "Chat name", kk: "Чат атауы" })} onClose={onClose}>
    <form className="vv-list-new" onSubmit={submit}>
      <input autoFocus value={name} maxLength={80} enterKeyHint="done" onFocus={(event) => event.target.select()} onChange={(event) => setName(event.target.value)} aria-label={tx({ ru: "Название чата", en: "Chat name", kk: "Чат атауы" })} />
      <button type="submit" className="press" disabled={!clean} aria-label={tx({ ru: "Сохранить название", en: "Save the name", kk: "Атауын сақтау" })}><Check aria-hidden /></button>
    </form>
  </HoldSheet>;
}
