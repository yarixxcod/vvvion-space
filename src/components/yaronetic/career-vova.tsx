import { useCallback, useEffect, useRef, type CSSProperties, type Ref } from "react";
import { careerFace, STAGES, type Mood } from "@/lib/career/career";
import { closeCareerSound, playCareerSound, type CareerSound } from "@/lib/career/sound";
import { cn } from "@/lib/utils";

export const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.classList.contains("vv-reduce-motion") || document.documentElement.classList.contains("vv-lowend");

/** The picture is 680 by 880; the skeleton is written in percent of it. */
const X = 6.8, Y = 8.8;

/**
 * Vova with a skeleton: while he walks, his picture is cut into the body and two legs; a mood draws other eyes and another mouth over his face.
 * data-walk and data-mood are set from outside, so a tap does not redraw the page.
 */
export function VovaFigure({ stage, className, ref }: { stage: number; className?: string; ref?: Ref<HTMLSpanElement> }) {
  const src = careerFace(stage), { hip, l, r, mid, foot, eyes, mouth, skin, lip } = STAGES[stage - 1]!.rig;
  const up = hip - 2.5;
  const body = `polygon(0 0, 100% 0, 100% 86%, ${r}% 86%, ${r}% ${hip}%, ${l}% ${hip}%, ${l}% 86%, 0 86%)`;
  const left = `polygon(${l}% ${up}%, ${mid + .3}% ${up}%, ${foot + .3}% 100%, 0 100%, 0 86%, ${l}% 86%)`;
  const right = `polygon(${mid - .3}% ${up}%, ${r}% ${up}%, ${r}% 86%, 100% 86%, 100% 100%, ${foot - .3}% 100%)`;
  const e = eyes[4]! * X, w = mouth[2]! * X, mx = mouth[0]! * X, my = mouth[1]! * Y;
  const pair = [[eyes[0]! * X, eyes[1]! * Y], [eyes[2]! * X, eyes[3]! * Y]] as const;
  const picture = { src, alt: "", width: 680, height: 880, draggable: false } as const;
  const grin = (deep: number) => `M${mx - w} ${my - w * .32} Q${mx} ${my - w * .06} ${mx + w} ${my - w * .32} Q${mx + w * .82} ${my + w * deep} ${mx} ${my + w * deep} Q${mx - w * .82} ${my + w * deep} ${mx - w} ${my - w * .32}Z`;
  return (
    <span ref={ref} className={cn("cr-vova", className)} style={{ "--hip": `${hip}%`, "--mid": `${mid}%` } as CSSProperties}>
      <img {...picture} className="cr-whole" />
      <span className="cr-parts"><img {...picture} className="cr-leg" style={{ clipPath: left }} /><img {...picture} className="cr-leg cr-leg--right" style={{ clipPath: right }} /><img {...picture} style={{ clipPath: body }} /></span>
      <svg viewBox="0 0 680 880" aria-hidden className="cr-mood" fill="none" stroke="#21130f" strokeWidth={e * .27} strokeLinecap="round" strokeLinejoin="round">
        {pair.map(([x, y]) => <ellipse key={x} cx={x} cy={y} rx={e * 1.16} ry={e * .82} fill={skin} stroke="none" />)}
        <g className="cr-glad">{pair.map(([x, y]) => <path key={x} d={`M${x - e * .85} ${y + e * .32} Q${x} ${y - e * .95} ${x + e * .85} ${y + e * .32}`} />)}</g>
        <g className="cr-joy"><path d={grin(.62)} fill="#6b1f22" /><path d={`M${mx - w * .78} ${my - w * .2} Q${mx} ${my} ${mx + w * .78} ${my - w * .2} L${mx + w * .66} ${my + w * .08} Q${mx} ${my + w * .24} ${mx - w * .66} ${my + w * .08}Z`} fill="#fff" stroke="none" /></g>
        <g className="cr-laugh"><path d={grin(1.12)} fill="#6b1f22" /><path d={`M${mx - w * .78} ${my - w * .2} Q${mx} ${my} ${mx + w * .78} ${my - w * .2} L${mx + w * .68} ${my + w * .12} Q${mx} ${my + w * .3} ${mx - w * .68} ${my + w * .12}Z`} fill="#fff" stroke="none" /><ellipse cx={mx} cy={my + w * .8} rx={w * .42} ry={w * .2} fill="#e4736c" stroke="none" /></g>
        <g className="cr-cry">
          {pair.map(([x, y]) => <path key={x} d={`M${x - e * .85} ${y - e * .1} Q${x} ${y + e * .75} ${x + e * .85} ${y - e * .1}`} />)}
          <ellipse cx={mx} cy={my} rx={w * 1.32} ry={w * .52} fill={lip} stroke="none" />
          <path d={`M${mx - w * .62} ${my + w * .42} Q${mx - w * .5} ${my - w * .42} ${mx} ${my - w * .42} Q${mx + w * .5} ${my - w * .42} ${mx + w * .62} ${my + w * .42} Q${mx} ${my + w * .12} ${mx - w * .62} ${my + w * .42}Z`} fill="#6b1f22" />
          {pair.map(([x, y], at) => [0, 1].map((drop) => <path key={`${at}${drop}`} className="cr-tear" style={{ animationDelay: `${drop * .45 + at * .2}s` }} d={`M${x + (at ? e * .5 : -e * .5)} ${y + e * .5} q${e * .42} ${e * .62} 0 ${e * .9} q${-e * .42} ${-e * .28} 0 ${-e * .9}Z`} fill="#8fd4ff" stroke="#3f8fc4" strokeWidth={e * .09} />))}
        </g>
      </svg>
    </span>
  );
}

const BODY: Record<Mood, { frames: Keyframe[]; ms: number; sound: CareerSound; loud: number }> = {
  laugh: { ms: 1_500, sound: "laugh", loud: .5, frames: [{ transform: "none" }, ...[0, 1, 2, 3, 4].flatMap((at) => [{ transform: `translateY(-1.6%) rotate(${at % 2 ? 1.6 : -1.6}deg) scale(1.01,.985)` }, { transform: "translateY(0) scale(.995,1.01)" }]), { transform: "none" }] },
  joy: { ms: 1_300, sound: "joy", loud: .45, frames: [{ transform: "none" }, { transform: "scale(1.06,.92)" }, { transform: "translateY(-9%) scale(.96,1.05)" }, { transform: "scale(1.05,.94)" }, { transform: "translateY(-5%) rotate(2deg) scale(.98,1.03)" }, { transform: "none" }] },
  cry: { ms: 2_600, sound: "cry", loud: .4, frames: [{ transform: "none" }, ...[0, 1, 2, 3].flatMap(() => [{ transform: "scale(1.02,.955)" }, { transform: "scale(1.012,.97)" }]), { transform: "scale(1.02,.95)" }, { transform: "none" }] },
};

/** Everything Vova does by himself: his moods, his walks and the sounds of both. */
export function useVova(sound: boolean) {
  const figure = useRef<HTMLSpanElement>(null);
  const way = useRef<HTMLSpanElement>(null);
  const on = useRef(sound);
  on.current = sound;
  const mood = useRef(0);
  const steps = useRef(0);
  useEffect(() => () => { window.clearTimeout(mood.current); window.clearInterval(steps.current); closeCareerSound(); }, []);
  const play = useCallback((name: CareerSound, loud?: number) => { if (on.current) playCareerSound(name, loud); }, []);
  const move = useCallback((frames: Keyframe[], duration: number, easing = "ease-in-out") => { if (!calm()) figure.current?.animate(frames, { duration, easing }); }, []);
  const feel = useCallback((next: Mood, quiet = false) => {
    const one = figure.current, how = BODY[next];
    if (!one) return;
    one.dataset.mood = next;
    window.clearTimeout(mood.current);
    mood.current = window.setTimeout(() => { delete one.dataset.mood; }, how.ms);
    move(how.frames, how.ms);
    if (!quiet) play(how.sound, how.loud);
  }, [move, play]);
  /** A walk through the points, in percent of the width of the figure. The last one is where he stands: 0. */
  const walk = useCallback((points: number[], pace = 1) => {
    const one = figure.current, road = way.current;
    if (!one || !road || calm() || "walk" in one.dataset) return;
    const far = points.reduce((sum, at, i) => sum + Math.abs(at - (points[i - 1] ?? at)), 0), ms = Math.max(1_100, far * 34) / pace;
    one.dataset.walk = "";
    one.style.setProperty("--pace", `${.56 / pace}s`);
    window.clearInterval(steps.current);
    steps.current = window.setInterval(() => play("step", .22), 280 / pace);
    const run = road.animate(points.map((at) => ({ transform: `translateX(${at}%)` })), { duration: ms, easing: "linear" });
    run.onfinish = run.oncancel = () => { window.clearInterval(steps.current); delete one.dataset.walk; };
  }, [play]);
  return { figure, way, play, move, feel, walk };
}
