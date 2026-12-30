import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { lookColors, PetFace } from "@/components/yaronetic/look-face";
import { putOnLook, useMyLooks, wornLook } from "@/components/yaronetic/worn-look";
import { FACE_COLORS, FACE_VARIANTS, ModelFace, type FaceMood, type FaceVariant } from "@/components/yaronetic/model-face";
import { pushBackLayer } from "@/lib/app-back";
import { useTx } from "@/lib/lang";
import "./face-stage.css";

/** An assistant on a floor of its own: it turns after the finger, breathes, jumps and shows its emotions. */
export function FaceStage({ face, chosen, own = false, onChoose, onClose }: { /** Signed in: the looks of the account stand here too. */ own?: boolean; face: FaceVariant; chosen: FaceVariant; onChoose: (face: FaceVariant) => void; onClose: () => void }) {
  const tx = useTx();
  const [now, setNow] = useState(face), [worn] = useState(wornLook), [look, setLook] = useState(worn), looks = useMyLooks(own), same = look ? look.id === worn?.id : !worn && now === chosen;
  const [mood, setMood] = useState<FaceMood>("idle");
  const [poke, setPoke] = useState(false);
  const stage = useRef<HTMLDivElement>(null), held = useRef<{ x: number; y: number; moved: boolean } | null>(null), close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const back = pushBackLayer(() => close.current());
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") { event.stopPropagation(); close.current(); } };
    window.addEventListener("keydown", key, true);
    return () => { back(); window.removeEventListener("keydown", key, true); };
  }, []);
  const turn = (x: number, y: number, slow: boolean) => {
    const node = stage.current;
    if (!node) return;
    node.style.setProperty("--rx", String(Math.max(-34, Math.min(34, x)))); node.style.setProperty("--ry", String(Math.max(-16, Math.min(16, y))));
    const body = node.querySelector<HTMLElement>(".fs-body");
    if (body) body.style.transition = slow ? "transform .7s cubic-bezier(.2,1.4,.4,1)" : "none";
  };
  const down = (event: PointerEvent) => { held.current = { x: event.clientX, y: event.clientY, moved: false }; event.currentTarget.setPointerCapture(event.pointerId); };
  const move = (event: PointerEvent) => {
    const from = held.current;
    if (!from) return;
    const x = event.clientX - from.x, y = event.clientY - from.y;
    if (Math.hypot(x, y) > 8) from.moved = true;
    turn(x / 5, y / 9, false);
  };
  const up = () => {
    if (held.current && !held.current.moved) { setPoke(false); requestAnimationFrame(() => setPoke(true)); setMood("happy"); window.setTimeout(() => setMood((old) => old === "happy" ? "idle" : old), 2_200); }
    held.current = null;
    turn(0, 0, true);
  };
  const [light, , shade] = look ? lookColors(look.code) : FACE_COLORS[now], name = look ? look.title || tx({ ru: "Мой облик", en: "My look", kk: "Менің келбетім" }) : tx(FACE_VARIANTS.find((item) => item.id === now)!.label);
  const moods: [FaceMood, string][] = [
    ["idle", tx({ ru: "Спокойствие", en: "Calm", kk: "Сабыр" })], ["think", tx({ ru: "Думает", en: "Thinking", kk: "Ойланады" })], ["talk", tx({ ru: "Говорит", en: "Speaking", kk: "Сөйлейді" })],
    ["happy", tx({ ru: "Радуется", en: "Happy", kk: "Қуанады" })], ["oops", tx({ ru: "Огорчён", en: "Upset", kk: "Мұңды" })],
  ];
  return createPortal(
    <div ref={stage} className="fs" data-mood={mood} role="dialog" aria-modal="true" aria-label={name} style={{ "--fs-light": light, "--fs-shade": shade, pointerEvents: "auto" } as CSSProperties}>
      <div className="fs-top"><span />
        <button type="button" autoFocus className="press fs-round" aria-label={tx({ ru: "Закрыть", en: "Close", kk: "Жабу" })} onClick={onClose}><X className="size-5" /></button></div>
      <div className="fs-room" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <div className="fs-floor" />
        <div className={`fs-actor ${poke ? "fs-poke" : ""}`} onAnimationEnd={(event) => { if (event.animationName === "fs-poke") setPoke(false); }}>
          <div className="fs-mirror"><PetFace look={look?.code} variant={now} mood={mood} size={300} /></div>
          <div className="fs-shadow" />
          <div className="fs-body"><div className="fs-move"><PetFace look={look?.code} variant={now} mood={mood} size={300} /></div><div className="fs-shine" /></div>
          {mood === "happy" ? Array.from({ length: 10 }, (_, at) => <i key={at} className="fs-bit" style={{ left: "48%", top: "34%", animationDelay: `${(at % 5) * .12}s`, "--fs-bit": at % 2 ? light : "#fff", "--bx": `${Math.cos(at * .63) * 11}rem`, "--by": `${-Math.abs(Math.sin(at * .63 + .4)) * 9 - 2}rem` } as CSSProperties} />) : null}
        </div>
      </div>
      <p className="fs-name">{name}</p>
      <div className="fs-row" role="group" aria-label={tx({ ru: "Эмоции", en: "Emotions", kk: "Эмоциялар" })}>{moods.map(([id, label]) => <button key={id} type="button" className="press fs-pill" aria-pressed={mood === id} onClick={() => setMood(id)}>{label}</button>)}</div>
      <div className="fs-row !pt-0">{looks.map((item) => <button key={item.id} type="button" className="press fs-round !size-14 !shrink-0 data-[on=true]:!bg-white/35" data-on={look?.id === item.id} aria-pressed={look?.id === item.id} aria-label={item.title} onClick={() => { setLook(item); setMood("idle"); }}><PetFace look={item.code} variant={face} size={42} /></button>)}{FACE_VARIANTS.map((item) => <button key={item.id} type="button" className="press fs-round !size-14 !shrink-0 data-[on=true]:!bg-white/35" data-on={!look && now === item.id} aria-pressed={!look && now === item.id} aria-label={tx(item.label)} onClick={() => { setLook(null); setNow(item.id); setMood("idle"); }}><ModelFace name="" variant={item.id} size={42} /></button>)}</div>
      <button type="button" className="press fs-pick" disabled={same} onClick={() => { if (look) void putOnLook(look).catch(() => undefined); else onChoose(now); onClose(); }}>{same ? tx({ ru: "Это лицо выбрано", en: "This face is chosen", kk: "Бұл бет таңдалған" }) : tx({ ru: "Выбрать", en: "Choose", kk: "Таңдау" })}</button>
    </div>, document.body);
}
