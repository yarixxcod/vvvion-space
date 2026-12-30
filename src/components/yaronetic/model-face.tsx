import { useEffect, useId, useState } from "react";
import { LookFace } from "./look-face";
import type { LookCode } from "@/lib/pet/look-core";

export const FACE_VARIANTS = [
  { id: "pebble", label: { ru: "Камешек", en: "Pebble", kk: "Малтатас" } },
  { id: "moon", label: { ru: "Луна", en: "Moon", kk: "Ай" } },
  { id: "spark", label: { ru: "Искра", en: "Spark", kk: "Ұшқын" } },
  { id: "visor", label: { ru: "Визор", en: "Visor", kk: "Қалқанша" } },
  { id: "bloom", label: { ru: "Бутон", en: "Bud", kk: "Бүршік" } },
  { id: "pixel", label: { ru: "Пиксель", en: "Pixel", kk: "Пиксель" } },
] as const;

export type FaceVariant = (typeof FACE_VARIANTS)[number]["id"];
export type FaceMood =
  "idle" | "think" | "talk" | "happy" | "oops" | "look" | "wonder" | "draw" | "seek";

const PASSING: Record<string, FaceMood[]> = {
  idle: ["idle"],
  think: ["think", "look", "wonder", "seek"],
  talk: ["talk", "happy", "look"],
  draw: ["draw", "look", "wonder"],
  seek: ["seek", "look", "wonder", "think"],
  oops: ["oops"],
  happy: ["happy"],
};

export function usePassingMood(kind: keyof typeof PASSING): FaceMood {
  const [index, setIndex] = useState(0);
  useEffect(() => {
    const set = PASSING[kind] ?? PASSING.idle;
    setIndex(0);
    if (set.length < 2) return;
    const reduced =
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      document.documentElement.classList.contains("vv-reduce-motion") ||
      document.documentElement.classList.contains("vv-lowend");
    if (reduced) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) setIndex((value) => (value + 1) % set.length);
    }, 1600);
    return () => window.clearInterval(timer);
  }, [kind]);
  const set = PASSING[kind] ?? PASSING.idle;
  return set[index % set.length] ?? "idle";
}

export function isFaceVariant(value: string | null | undefined): value is FaceVariant {
  return FACE_VARIANTS.some((item) => item.id === value);
}

type Expression = "calm" | "thinking" | "speaking" | "joy" | "error";

const EXPRESSIONS: Record<FaceMood, Expression> = {
  idle: "calm",
  think: "thinking",
  talk: "speaking",
  happy: "joy",
  oops: "error",
  look: "thinking",
  wonder: "speaking",
  draw: "joy",
  seek: "thinking",
};

export const FACE_COLORS = {
  pebble: ["#b8add4", "#8778ad", "#534675", 36, 28, 72, 55],
  moon: ["#89a6c4", "#567291", "#2e4159", 35, 28, 72, 58],
  spark: ["#ffd97d", "#f0a83c", "#b86b18", 40, 32, 68, 55],
  visor: ["#96ba97", "#6c946e", "#48694a", 0, 0, 100, 55],
  // Keep the stored ID "bloom"; it is the supplied Bud character.
  bloom: ["#a8899f", "#7c5d73", "#4e3647", 38, 32, 70, 58],
  pixel: ["#b8785c", "#8f543b", "#5c3221", 0, 0, 100, 60],
} as const;

function OrganicFace({ expression, face }: { expression: Expression; face: FaceVariant }) {
  const eyeY = face === "moon" || face === "spark" ? 62 : face === "bloom" ? 64 : 63;
  const mouthY = face === "spark" ? 78 : face === "bloom" ? 77 : 75;
  const cheekY = face === "moon" ? 70 : face === "pebble" ? 71 : 72;
  const cat = face === "spark";
  const eyeR = cat ? 6.4 : 6.2;
  const joy = expression === "joy",
    thinking = expression === "thinking";
  return (
    <>
      <g fill="#e88aa6" opacity={joy ? 0.45 : expression === "calm" ? 0.25 : 0.18}>
        <ellipse cx="38" cy={cheekY} rx="6.5" ry="3.8" />
        <ellipse cx="82" cy={cheekY} rx="6.5" ry="3.8" />
      </g>
      {[44, 76].map((x, index) => (
        <g key={x}>
          {joy ? (
            <path
              d={`M${x - 6} ${eyeY + 1}Q${x} ${eyeY - 7} ${x + 6} ${eyeY + 1}`}
              fill="none"
              stroke="#1e1828"
              strokeWidth="3.2"
              strokeLinecap="round"
            />
          ) : (
            <g className="ai-face-eyes" style={{ transformOrigin: `${x}px ${eyeY}px` }}>
              {thinking && <circle cx={x} cy={eyeY} r={eyeR + 0.8} fill="#f5f3fa" />}
              <circle
                cx={x + (thinking ? 1.8 : 0)}
                cy={eyeY - (thinking ? 1.6 : 0)}
                r={eyeR - (thinking ? 1.4 : 0)}
                fill="#1b1526"
              />
              <circle
                cx={x + (thinking ? 3 : -1.8)}
                cy={eyeY - (thinking ? 2.8 : 2)}
                r={thinking ? 1.7 : 2.1}
                fill="#fff"
              />
              {!thinking && <circle cx={x + 1.8} cy={eyeY + 2} r=".9" fill="#fff" opacity=".65" />}
            </g>
          )}
          <path
            d={`M${x - 5} ${eyeY - 11}Q${x} ${eyeY - (thinking ? (index ? 11 : 16) : joy ? 14 : 13)} ${x + 5} ${eyeY - (thinking && index ? 9 : 11)}`}
            fill="none"
            stroke="#2c243b"
            strokeWidth={thinking ? 2.4 : 2.2}
            strokeLinecap="round"
            opacity={thinking ? 1 : 0.8}
          />
        </g>
      ))}
      {cat && <ellipse cx="60" cy={mouthY - 6} rx="3.2" ry="2.2" fill="#2d1c16" />}
      {joy ? (
        <>
          {cat && (
            <path
              d="M51 70Q55.5 74 60 70Q64.5 74 69 70"
              fill="none"
              stroke="#23192d"
              strokeWidth="2.6"
              strokeLinecap="round"
            />
          )}
          <path
            d={cat ? "M54 72Q60 82 66 72Z" : "M51 72Q60 83 69 72Z"}
            fill="#3a1d2e"
            stroke={cat ? "none" : "#23192d"}
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <path
            d={cat ? "M56.5 76.5Q60 79.5 63.5 76.5Z" : "M54.5 76.5Q60 80.5 65.5 76.5Z"}
            fill="#ef7a96"
          />
        </>
      ) : expression === "speaking" ? (
        <g className="ai-face-speaking" style={{ transformOrigin: `60px ${mouthY + 1}px` }}>
          <ellipse
            cx="60"
            cy={mouthY + 1}
            rx="5.5"
            ry="4.5"
            fill="#3a1d2e"
            stroke="#23192d"
            strokeWidth="1.8"
          />
          <ellipse cx="60" cy={mouthY + 3.2} rx="3" ry="1.8" fill="#ef7a96" />
        </g>
      ) : (
        <path
          d={
            thinking || expression === "error"
              ? `M55 ${mouthY + 1}Q60 ${mouthY - (thinking ? 2 : 5)} 65 ${mouthY + 1}`
              : cat
                ? `M52 ${mouthY - 2}Q56 ${mouthY + 2} 60 ${mouthY - 1.5}Q64 ${mouthY + 2} 68 ${mouthY - 2}`
                : `M53 ${mouthY - 1}Q60 ${mouthY + 4} 67 ${mouthY - 1}`
          }
          fill="none"
          stroke="#23192d"
          strokeWidth="2.6"
          strokeLinecap="round"
        />
      )}
    </>
  );
}

type Pixel = [x: number, y: number, width: number, height: number, rx?: number, fill?: string];
const PIXEL_EYES: Pixel[] = [
  [39, 52, 8, 9, 2],
  [41, 54, 3, 3, 0, "#2a1c17"],
  [67, 52, 8, 9, 2],
  [69, 54, 3, 3, 0, "#2a1c17"],
];
const PIXELS: Record<Expression, Pixel[]> = {
  calm: [...PIXEL_EYES, [51, 69, 14, 3], [48, 67, 3, 3], [65, 67, 3, 3]],
  speaking: [...PIXEL_EYES, [50, 67, 16, 4], [53, 71, 10, 4]],
  joy: [
    [38, 54, 4, 4],
    [42, 50, 4, 4],
    [46, 54, 4, 4],
    [66, 54, 4, 4],
    [70, 50, 4, 4],
    [74, 54, 4, 4],
    [48, 68, 20, 4],
    [52, 72, 12, 4],
  ],
  thinking: [
    [38, 54, 10, 3],
    [41, 57, 4, 3],
    [64, 54, 10, 3],
    [67, 57, 4, 3],
    [52, 70, 10, 3],
    [77, 46, 5, 3],
    [80, 49, 3, 4],
    [77, 53, 4, 3],
    [77, 58, 3, 3],
  ],
  error: [...PIXEL_EYES, [51, 67, 14, 3], [48, 69, 3, 3], [65, 69, 3, 3]],
};

function ScreenFace({ expression, pixel }: { expression: Expression; pixel: boolean }) {
  if (pixel)
    return (
      <g fill="#f7c594">
        {PIXELS[expression].map(([x, y, width, height, rx, fill]) => (
          <rect key={`${x}-${y}`} x={x} y={y} width={width} height={height} rx={rx} fill={fill} />
        ))}
      </g>
    );
  const color = "#f5e6a8";
  if (expression === "thinking")
    return (
      <g fill={color} strokeLinecap="round">
        <path
          d="M40 53H49M71 55H80M51 70Q57 67 62 70"
          fill="none"
          stroke={color}
          strokeWidth="2.6"
        />
        <circle cx="45" cy="58" r="2.8" />
        <circle cx="76" cy="59" r="2.8" />
        {[67, 72, 77].map((x) => (
          <circle key={x} cx={x} cy="72" r="1.6" />
        ))}
      </g>
    );
  if (expression === "speaking")
    return (
      <g fill={color}>
        <circle cx="45" cy="56" r="4" />
        <circle cx="75" cy="56" r="4" />
        <path
          className="ai-face-speaking"
          style={{ transformOrigin: "60px 70px" }}
          d="M49 69Q54 66 60 69Q66 66 71 69Q66 75 60 73Q54 75 49 69Z"
        />
      </g>
    );
  return (
    <g fill="none" stroke={color} strokeWidth="3.2" strokeLinecap="round">
      <path
        d={
          expression === "joy"
            ? "M39 58Q44 51 49 58M71 58Q76 51 81 58"
            : "M40 58Q44.5 52 49 58M71 58Q75.5 52 80 58"
        }
      />
      {expression === "joy" ? (
        <path d="M50 67Q60 78 70 67Z" fill={color} stroke="none" />
      ) : (
        <path d={expression === "error" ? "M51 69Q60 62 69 69" : "M51 67Q60 74 69 67"} />
      )}
    </g>
  );
}

/** The figure of the assistant, or the pet in the look drawn for its owner. */
export function ModelFace({ look, fresh, ...rest }: Parameters<typeof PlainFace>[0] & { look?: LookCode | null; fresh?: boolean }) {
  return look ? <LookFace code={look} fresh={fresh} size={rest.size} mood={rest.mood ?? "idle"} expression={EXPRESSIONS[rest.mood ?? "idle"]} /> : <PlainFace {...rest} />;
}

function PlainFace({
  mood = "idle",
  size = 36,
  variant = "pebble",
}: {
  // Keep the shared component contract; colour now belongs to the character.
  name: string;
  mood?: FaceMood;
  size?: number;
  variant?: FaceVariant;
}) {
  const id = useId();
  const [light, middle, shade, cx, cy, radius, mid] = FACE_COLORS[variant];
  const expression = EXPRESSIONS[mood];
  const screen = variant === "visor" || variant === "pixel";
  const gradient = `url(#${id})`;
  const stops = (
    <>
      <stop stopColor={light} />
      <stop offset={`${mid}%`} stopColor={middle} />
      <stop offset="100%" stopColor={shade} />
    </>
  );
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      className="ai-face shrink-0"
      data-mood={mood}
      data-face={variant}
      data-expression={expression}
      aria-hidden="true"
    >
      <defs>
        {screen ? (
          <linearGradient
            id={id}
            x1="0%"
            y1="0%"
            x2={variant === "pixel" ? "100%" : "0%"}
            y2="100%"
          >
            {stops}
          </linearGradient>
        ) : (
          <radialGradient id={id} cx={`${cx}%`} cy={`${cy}%`} r={`${radius}%`}>
            {stops}
          </radialGradient>
        )}
      </defs>
      <g className="ai-face-body">
        {variant === "pebble" && (
          <>
            <path
              d="M62 18C84 18 103 44 103 69C103 93 85 102 60 102C35 102 17 92 17 69C17 45 39 18 62 18Z"
              fill={gradient}
            />
            <ellipse
              cx="47"
              cy="31"
              rx="14"
              ry="6"
              transform="rotate(-18 47 31)"
              fill="#fff"
              opacity=".16"
            />
          </>
        )}
        {variant === "moon" && (
          <>
            <circle cx="60" cy="60" r="42" fill={gradient} />
            <g fill="#3b516b" opacity=".52">
              <circle cx="31" cy="46" r="5.5" />
              <circle cx="27" cy="65" r="4" />
              <circle cx="38" cy="83" r="6" />
              <circle cx="88" cy="73" r="5" />
              <circle cx="85" cy="54" r="3" />
            </g>
            <path d="M77 27A8.5 8.5 0 1 0 85 41A6.5 6.5 0 1 1 77 27Z" fill="#f7efc8" />
          </>
        )}
        {variant === "spark" && (
          <>
            <path d="M26 50L20 20 48 33ZM94 50L100 20 72 33Z" fill="#e0942b" />
            <path d="M28 45L24 26 42 35ZM92 45L96 26 78 35Z" fill="#b86820" />
            <path
              d="M22 63C14 66 15 74 25 77C30 92 44 99 60 99C76 99 90 92 95 77C105 74 106 66 98 63C98 42 82 29 60 29C57 22 53 22 50 28C46 25 43 26 42 32C29 37 22 48 22 63Z"
              fill={gradient}
            />
            <path
              d="M31 74C36 89 48 95 60 95C72 95 84 89 89 74C82 70 72 72 60 72C48 72 38 70 31 74Z"
              fill="#ffe8b0"
              opacity=".55"
            />
          </>
        )}
        {variant === "bloom" && (
          <>
            <path d="M58 31C52 21 44 19 42 23C45 28 52 32 58 33Z" fill="#8f6c84" />
            <path d="M60 31C67 19 76 18 78 22C74 28 67 32 60 33Z" fill="#9e7a93" />
            <path
              d="M23 58C12 52 12 45 19 45C25 46 28 51 28 56ZM97 58C108 52 108 45 101 45C95 46 92 51 92 56Z"
              fill="#7c5d73"
            />
            <path
              d="M60 28C76 28 97 46 97 70C97 91 81 101 60 101C39 101 23 91 23 70C23 46 44 28 60 28Z"
              fill={gradient}
            />
          </>
        )}
        {variant === "visor" && (
          <>
            <path d="M60 22V33" stroke="#6c946e" strokeWidth="4" strokeLinecap="round" />
            <circle cx="60" cy="19" r="4.5" fill="#96ba97" />
            <rect x="17" y="54" width="9" height="20" rx="4.5" fill="#5b805d" />
            <rect x="94" y="54" width="9" height="20" rx="4.5" fill="#5b805d" />
            <rect x="24" y="32" width="72" height="62" rx="18" fill={gradient} />
            <rect
              x="33"
              y="42"
              width="54"
              height="39"
              rx="11"
              fill="#182219"
              stroke="#3c573e"
              strokeWidth="2.5"
            />
            {[73, 79, 85].map((x) => (
              <circle key={x} cx={x} cy="87" r="2" fill="#436145" />
            ))}
          </>
        )}
        {variant === "pixel" && (
          <>
            <path d="M76 34L84 20" stroke="#9e6046" strokeWidth="3.5" strokeLinecap="round" />
            <circle cx="85" cy="19" r="3.5" fill="#b8785c" />
            <rect x="22" y="34" width="76" height="60" rx="15" fill={gradient} />
            <rect
              x="30"
              y="42"
              width="54"
              height="39"
              rx="9"
              fill="#211612"
              stroke="#5e3626"
              strokeWidth="2.5"
            />
            {[33, 38, 43].map((x) => (
              <rect key={x} x={x} y="85" width="3" height="5" rx="1" fill="#5c3221" />
            ))}
            <circle cx="77" cy="87" r="2.2" fill="#b8785c" />
          </>
        )}
        <g className="ai-face-look">
          {screen ? (
            <ScreenFace expression={expression} pixel={variant === "pixel"} />
          ) : (
            <OrganicFace expression={expression} face={variant} />
          )}
        </g>
      </g>
    </svg>
  );
}
