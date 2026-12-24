import { useState } from "react";
import { Check, ImageIcon } from "lucide-react";
import { useTx } from "@/lib/lang";
import "./agent-task.css";

const LAST = "vv-image-model";
const lastUsed = () => { try { return localStorage.getItem(LAST) ?? ""; } catch { return ""; } };

/** A quiet gradient of its own for every model, so the list can be told apart at a glance. */
function tint(name: string) {
  let hash = 7;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  const hue = hash % 360;
  return `linear-gradient(140deg, hsl(${hue} 42% 68%), hsl(${(hue + 48) % 360} 38% 42%))`;
}

/** The agent asks which generator should draw. */
export function ImageModelForm({ title, prompt, options, busy, onPick, onCancel }: {
  title: string; prompt?: string; options: { id: string; label: string }[]; busy?: boolean; onPick: (id: string) => void; onCancel: () => void;
}) {
  const tx = useTx();
  const [previous] = useState(lastUsed);
  const [chosen, setChosen] = useState(() => (options.find((item) => item.label === previous) ?? options[0])?.id ?? "");
  const [sent, setSent] = useState(false);
  const locked = busy || sent;
  return (
    <form className="tk-form" onSubmit={(event) => {
      event.preventDefault();
      const picked = options.find((item) => item.id === chosen);
      if (!picked || locked) return;
      try { localStorage.setItem(LAST, picked.label); } catch { /* optional */ }
      setSent(true);
      onPick(picked.id);
    }}>
      <div className="tk-form-head">
        <span className="tk-form-icon" aria-hidden="true"><ImageIcon /></span>
        <div className="min-w-0">
          <p className="tk-form-title">{title}</p>
          {prompt ? <p className="tk-form-prompt">{prompt}</p> : null}
        </div>
      </div>
      <div className="tk-models" role="radiogroup" aria-label={title}>
        {options.map((item) => (
          <label key={item.id} className="tk-model" data-on={item.id === chosen || undefined}>
            <input type="radio" name="image-model" value={item.id} checked={item.id === chosen} disabled={locked} onChange={() => setChosen(item.id)} />
            <span className="tk-swatch" style={{ backgroundImage: tint(item.label) }} aria-hidden="true">{item.id === chosen ? <Check /> : null}</span>
            <span className="tk-model-name">{item.label}{item.label === previous ? <small>{tx({ ru: "как в прошлый раз", en: "same as last time", kk: "өткен жолғыдай" })}</small> : null}</span>
          </label>
        ))}
      </div>
      <div className="tk-actions">
        <button type="submit" className="press tk-primary" disabled={locked || !chosen}>{tx({ ru: "Нарисовать", en: "Draw", kk: "Салу" })}</button>
        <button type="button" className="press tk-quiet" disabled={locked} onClick={() => { setSent(true); onCancel(); }}>{tx({ ru: "Не рисовать", en: "Do not draw", kk: "Салмау" })}</button>
      </div>
    </form>
  );
}
