import { useId, type CSSProperties, type ReactNode } from "react";
import { BODIES, roomOf, spanOf, type LookCode, type LookItem, type LookPart } from "@/lib/pet/look-core";
import { EXPRESSIONS, ModelFace, type FaceMood, type FaceVariant } from "./model-face";
import "./look-face.css";

type Of<K extends LookItem["k"]> = Extract<LookItem, { k: K }>;
const pick = <K extends LookItem["k"]>(code: LookCode, k: K) => code.find((item) => item.k === k) as Of<K> | undefined;
const PLAIN = { light: "#d9d6e3", middle: "#aca8bd", shade: "#6d687f" };
/** The three colours of a look: the light of the room, the floor and the crumbs take them too. */
export const lookColors = (code: LookCode): [string, string, string] => { const skin = pick(code, "skin") ?? PLAIN; const [light, shade] = roomOf(skin.light, skin.shade); return [light, skin.middle, shade]; };
/** How high the lips are, as a part of the figure: the food flies there. */
export const lookMouth = (code: LookCode) => (pick(code, "mouth")?.y ?? 75) / 120;

/** The pet: in the look drawn for its owner, or the usual figure of the assistant. */
export function PetFace({ look, variant, mood = "idle", size, fresh }: { look?: LookCode | null; variant: FaceVariant; mood?: FaceMood; size: number; fresh?: boolean }) {
  return look ? <LookFace code={look} fresh={fresh} size={size} mood={mood} expression={EXPRESSIONS[mood]} /> : <ModelFace name="" variant={variant} mood={mood} size={size} />;
}

/** Draws the code of a look: the same shapes, emotions and movements as the app has (LookArt.kt). */
export function LookFace({ code, mood, expression, size = 36, fresh = false }: { code: LookCode; mood: string; expression: string; size?: number; fresh?: boolean }) {
  const id = useId().replace(/:/g, "");
  const skin = pick(code, "skin") ?? PLAIN, body = pick(code, "body")?.d ?? BODIES.drop!, parts = code.filter((item): item is LookPart => item.k === "part");
  const layer = (at: LookPart["at"]) => parts.map((part, index) => part.at === at ? <Part key={index} part={part} paint={`${id}p${index}`} fresh={fresh} /> : null);
  return <svg width={size} height={size} viewBox="0 0 120 120" className={`ai-face look-face shrink-0 ${size < 60 && expression !== "joy" ? "look-small" : ""}`} data-mood={mood} data-expression={expression} aria-hidden="true">
    <defs>
      <radialGradient id={`${id}s`} cx="38%" cy="28%" r="74%"><stop stopColor={skin.light} /><stop offset="55%" stopColor={skin.middle} /><stop offset="100%" stopColor={skin.shade} /></radialGradient>
      <clipPath id={`${id}c`}><path d={body} /></clipPath>
    </defs>
    <g className="ai-face-body">
      {layer("back")}
      <path className="look-skin" d={body} fill={`url(#${id}s)`} />
      <g clipPath={`url(#${id}c)`}>{layer("skin")}</g>
      <g className="ai-face-look"><Face code={code} expression={expression} /></g>
      {layer("front")}
    </g>
  </svg>;
}

function Part({ part, paint, fresh }: { part: LookPart; paint: string; fresh: boolean }) {
  const span = part.t === "path" ? spanOf(part.d) : null;
  const middle = span ? [(span.left + span.right) / 2, (span.top + span.bottom) / 2] : part.t === "oval" ? [part.x, part.y] : part.t === "box" ? [part.x + part.w / 2, part.y + part.h / 2] : [60, 60];
  const look = {
    fill: part.fill ? (part.fill2 ? `url(#${paint})` : part.fill) : "none", stroke: part.line, strokeWidth: part.line ? part.wide : undefined, strokeLinecap: "round" as const, strokeLinejoin: "round" as const,
    opacity: part.a, transform: part.turn ? `rotate(${part.turn} ${middle[0]} ${middle[1]})` : undefined,
  };
  const form = part.t === "path" ? <path d={part.d} {...look} /> : part.t === "oval" ? <ellipse cx={part.x} cy={part.y} rx={part.rx} ry={part.ry} {...look} /> : <rect x={part.x} y={part.y} width={part.w} height={part.h} rx={part.r} {...look} />;
  const alive = part.move ? <g className={`look-${part.move}`} style={{ transformOrigin: `${part.px}px ${part.py}px` }}>{form}</g> : form;
  const whole: ReactNode = <>{part.fill && part.fill2 ? <defs><linearGradient id={paint} x1="0" y1="0" x2="0" y2="1"><stop stopColor={part.fill} /><stop offset="100%" stopColor={part.fill2} /></linearGradient></defs> : null}{alive}{part.mirror ? <g transform="matrix(-1 0 0 1 120 0)">{alive}</g> : null}</>;
  // What lies near the eyes turns together with them, or glasses would slide off.
  const near = part.at === "front" && middle[1]! >= 44 && middle[1]! <= 86;
  return fresh ? <g className="look-new" style={{ transformOrigin: `${middle[0]}px ${middle[1]}px` } as CSSProperties}>{near ? <g className="ai-face-look">{whole}</g> : whole}</g> : near ? <g className="ai-face-look">{whole}</g> : whole;
}

function Face({ code, expression }: { code: LookCode; expression: string }) {
  const eyes = pick(code, "eyes") ?? { kind: "round", x: 16, y: 63, r: 6.2, color: "#1b1526", iris: "#5b8def" }, brow = pick(code, "brow"), cheeks = pick(code, "cheeks");
  const joy = expression === "joy", thinking = expression === "thinking", sad = expression === "error", { y, r } = eyes;
  const cheek = cheeks?.color ?? "#e88aa6", hair = brow?.color ?? "#2c243b", arc = eyes.kind === "slit" ? eyes.iris : eyes.color;
  return <>
    {cheek ? <g fill={cheek} opacity={joy ? .6 : .34}>{[-1, 1].map((side) => <ellipse key={side} cx={60 + side * (eyes.x + 6)} cy={cheeks?.y ?? y + 8} rx="6.5" ry="3.8" />)}</g> : null}
    {[-1, 1].map((side) => {
      const x = 60 + side * eyes.x;
      return <g key={side}>
        {joy ? <path d={`M${x - r} ${y + 1}Q${x} ${y - r - 1.5} ${x + r} ${y + 1}`} fill="none" stroke={arc} strokeWidth="3.2" strokeLinecap="round" />
          : <g className="ai-face-eyes" style={{ transformOrigin: `${x}px ${y}px` }}><Eye kind={eyes.kind} x={x} y={y} r={r} color={eyes.color} iris={eyes.iris} dx={thinking ? r * .28 : 0} dy={thinking ? -r * .28 : sad ? r * .2 : 0} /></g>}
        {hair ? <path d={sad ? `M${x - 5} ${y - r - (side < 0 ? 3.4 : 6.6)}Q${x} ${y - r - 6} ${x + 5} ${y - r - (side < 0 ? 6.6 : 3.4)}` : `M${x - 5} ${y - r - 4.8}Q${x} ${y - r - (thinking ? (side > 0 ? 4.8 : 9.8) : joy ? 7.8 : 6.8)} ${x + 5} ${y - r - (thinking && side > 0 ? 2.8 : 4.8)}`} fill="none" stroke={hair} strokeWidth={brow?.wide ?? 2.2} strokeLinecap="round" opacity=".85" /> : null}
      </g>;
    })}
    <Mouth code={code} expression={expression} />
  </>;
}

function Eye({ kind, x, y, r, color, iris, dx, dy }: { kind: string; x: number; y: number; r: number; color: string; iris: string; dx: number; dy: number }) {
  if (kind === "human") return <><ellipse cx={x} cy={y} rx={r} ry={r * 1.08} fill="#fdfcff" stroke={color} strokeWidth="1.1" /><circle cx={x + dx} cy={y + dy} r={r * .62} fill={iris} /><circle cx={x + dx} cy={y + dy} r={r * .34} fill={color} /><circle cx={x + dx - r * .22} cy={y + dy - r * .26} r={r * .2} fill="#fff" /></>;
  if (kind === "slit") return <><circle cx={x} cy={y} r={r} fill={iris} stroke={color} strokeWidth="1.1" /><ellipse cx={x + dx} cy={y + dy} rx={r * .22} ry={r * .74} fill={color} /><circle cx={x - r * .34} cy={y - r * .36} r={r * .2} fill="#fff" /></>;
  if (kind === "button") return <><circle cx={x} cy={y} r={r} fill="none" stroke={color} strokeWidth="1.8" /><path d={`M${x - r * .45 + dx} ${y - r * .45 + dy}l${r * .9} ${r * .9}m0 ${-r * .9}l${-r * .9} ${r * .9}`} stroke={color} strokeWidth="2.2" strokeLinecap="round" /></>;
  return <><circle cx={x + dx * .6} cy={y + dy * .6} r={r} fill={color} /><circle cx={x - r * .29 + dx} cy={y - r * .32 + dy} r={r * .34} fill="#fff" /><circle cx={x + r * .29 + dx} cy={y + r * .32 + dy} r={r * .15} fill="#fff" opacity=".65" /></>;
}

function Mouth({ code, expression }: { code: LookCode; expression: string }) {
  const { kind, y, size, color } = pick(code, "mouth") ?? { kind: "smile", y: 75, size: 1, color: "#23192d" };
  const line = { fill: "none", stroke: color, strokeWidth: 2.6, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  const teeth = kind === "fangs", open = expression === "speaking", joy = expression === "joy", low = expression === "error", hm = expression === "thinking";
  return <g transform={`translate(60 ${y}) scale(${size})`}>
    {kind === "beak" ? <>
      <path className={open ? "look-beak" : undefined} d={open ? "M-6 1Q0 11 6 1Z" : joy ? "M-6 1Q0 9 6 1Z" : "M-5 1Q0 5 5 1Z"} fill={color} opacity=".78" />
      <path d={low ? "M-8 3Q0 -7 8 3Q0 1 -8 3Z" : "M-8 1Q0 -8 8 1Q0 4 -8 1Z"} fill={color} />
    </> : joy ? <>
      <path d="M-9 -3Q0 8 9 -3Z" fill="#3a1d2e" stroke={color} strokeWidth="2" strokeLinejoin="round" /><path d="M-5 2Q0 5.4 5 2Q0 -.4 -5 2Z" fill="#ef7a96" />
      {teeth ? <path d="M-6 -2.4L-4.4 1.4L-2.8 -2.4ZM2.8 -2.4L4.4 1.4L6 -2.4Z" fill="#fff" /> : null}
      {kind === "cat" ? <path d="M-9 -4Q-4.5 0 0 -4Q4.5 0 9 -4" {...line} /> : null}
    </> : open ? <g className="ai-face-speaking" style={{ transformOrigin: "0px 0px" }}>
      <ellipse cy="1" rx="5.5" ry="4.5" fill="#3a1d2e" stroke={color} strokeWidth="1.8" /><ellipse cy="3.2" rx="3" ry="1.8" fill="#ef7a96" />{teeth ? <path d="M-3.6 -2L-2.6 .8L-1.6 -2.8ZM1.6 -2.8L2.6 .8L3.6 -2Z" fill="#fff" /> : null}
    </g> : <>
      <path d={hm ? "M-5 1Q0 -2 5 1" : low ? "M-6 2Q0 -5 6 2" : kind === "cat" ? "M-8 -2Q-4 2.4 0 -1.5Q4 2.4 8 -2" : "M-7 -1Q0 4 7 -1"} {...line} />
      {teeth && !low && !hm ? <path d="M-4.6 .8L-3.4 4L-2.2 1.4ZM2.2 1.4L3.4 4L4.6 .8Z" fill="#fff" /> : null}
    </>}
  </g>;
}
