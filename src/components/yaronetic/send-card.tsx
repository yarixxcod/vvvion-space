import { X } from "lucide-react";
import { ProgressRing } from "@/components/yaronetic/progress-ring";
import type { Tick } from "@/lib/files/stream-out";
import { useLang, useTx } from "@/lib/lang";
import { sizeLabel } from "./upload-meter";
import "./send-card.css";

/** 3,4 МБ/с, ещё 12 с: how fast a file goes and when it is over. Nothing until the speed is known. */
export function usePace() {
  const tx = useTx(), lang = useLang();
  return (tick: Pick<Tick, "loaded" | "total" | "speed" | "idle">): string => {
    if (tick.idle) return tx({ ru: "Нет связи, продолжится само", en: "No connection, it goes on by itself", kk: "Байланыс жоқ, өзі жалғасады" });
    if (tick.total > 0 && tick.loaded >= tick.total) return tx({ ru: "Сохраняю", en: "Saving", kk: "Сақталуда" });
    if (!tick.speed) return "";
    const left = Math.ceil((tick.total - tick.loaded) / tick.speed);
    return `${sizeLabel(tick.speed, lang)}/${tx({ ru: "с", en: "s", kk: "с" })}` + (left > 2 ? tx({ ru: `, ещё ${left > 90 ? `${Math.round(left / 60)} мин` : `${left} с`}`, en: `, ${left > 90 ? `${Math.round(left / 60)} min` : `${left} s`} left`, kk: `, ${left > 90 ? `${Math.round(left / 60)} мин` : `${left} с`} қалды` }) : "");
  };
}
/** The name of a file as a person reads it: without the site it came from, dashes and underlines. */
export const plainName = (file: string) => file.replace(/\.[a-z0-9]{2,5}$/i, "").replace(/[([][^()[\]]*\.(?:com|org|net|ru|me|cc|kz|info|club|fm|biz)[^()[\]]*[)\]]/gi, "").replace(/_+/g, " ").replace(/\s{2,}/g, " ").trim() || file;

/** Files on their way, one line for all: what goes now, how fast, and how much of everything is done. */
export function SendCard({ name, at, of, tick, onStop }: { name: string; at: number; of: number; tick: Tick; onStop: () => void }) {
  const tx = useTx(), lang = useLang(), pace = usePace()(tick);
  const whole = of > 1 ? (at - 1 + tick.ratio) / of : tick.ratio;
  return <div className="snd" role="status"><ProgressRing plain ratio={tick.ratio} label={name} />
    <span><b>{plainName(name)}</b><small>{[of > 1 ? tx({ ru: `${at} из ${of}`, en: `${at} of ${of}`, kk: `${of} ішінен ${at}` }) : "", tick.total ? `${sizeLabel(tick.loaded, lang)} / ${sizeLabel(tick.total, lang)}` : ""].filter(Boolean).join(", ")}</small>{pace ? <small>{pace}</small> : null}</span>
    <button type="button" className="press" aria-label={tx({ ru: "Остановить загрузку", en: "Stop the upload", kk: "Жүктеуді тоқтату" })} onClick={onStop}><X aria-hidden /></button>
    <i aria-hidden><i style={{ transform: `scaleX(${Math.min(1, whole)})` }} /></i></div>;
}
