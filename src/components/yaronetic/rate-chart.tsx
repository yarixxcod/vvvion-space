import { useId, useState } from "react";
import { useTx } from "@/lib/lang";
import "./rates.css";

type Point = { at: number; value: number };
const W = 320;
const H = 120;
const PAD = 8;

function scale(points: readonly Point[]) {
  const values = points.map((point) => point.value);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const room = high - low || Math.abs(high) * 0.01 || 1;
  const from = points[0]!.at;
  const span = points.at(-1)!.at - from || 1;
  return { low, high, x: (at: number) => ((at - from) / span) * W, y: (value: number) => H - PAD - ((value - low) / room) * (H - 2 * PAD) };
}
const path = (points: readonly Point[], map: ReturnType<typeof scale>) =>
  points.map((point, index) => `${index ? "L" : "M"}${map.x(point.at).toFixed(1)} ${map.y(point.value).toFixed(1)}`).join("");

export function Spark({ points }: { points: readonly Point[] }) {
  if (points.length < 2) return <span className="rt-spark" />;
  return <svg className="rt-spark" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true"><path d={path(points, scale(points))} /></svg>;
}

/** One line, a crosshair under the finger or the arrow keys, and the same data as a table. */
export function RateChart({ points, label, format, when }: { points: readonly Point[]; label: string; format: (value: number) => string; when: (at: number) => string }) {
  const tx = useTx();
  const id = useId();
  const [active, setActive] = useState<number | null>(null);
  if (points.length < 2) return <p className="py-6 text-center text-sm text-muted">{tx({ ru: "История ещё собирается", en: "History is still being collected", kk: "Тарих әлі жиналуда" })}</p>;
  const map = scale(points);
  const shown = points[active ?? points.length - 1] ?? points.at(-1)!;
  const left = (map.x(shown.at) / W) * 100;
  const pick = (event: React.PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const at = points[0]!.at + ((event.clientX - box.left) / box.width) * (points.at(-1)!.at - points[0]!.at);
    setActive(points.reduce((best, point, index) => Math.abs(point.at - at) < Math.abs(points[best]!.at - at) ? index : best, 0));
  };
  return (
    <figure className="rt-chart">
      <div className="rt-plot" data-no-swipe tabIndex={0} role="img" aria-label={`${label}. ${when(shown.at)}: ${format(shown.value)}`} aria-describedby={id}
        onPointerDown={pick} onPointerMove={pick} onPointerLeave={() => setActive(null)} onBlur={() => setActive(null)}
        onKeyDown={(event) => {
          const step = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
          if (!step) return;
          event.preventDefault();
          setActive((current) => Math.min(points.length - 1, Math.max(0, (current ?? points.length - 1) + step)));
        }}>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
          <path className="rt-area" d={`${path(points, map)}L${W} ${H}L0 ${H}Z`} />
          <path className="rt-line" d={path(points, map)} />
        </svg>
        {active !== null ? <span className="rt-cross" style={{ insetInlineStart: `${left}%` }} /> : null}
        <span className="rt-dot" style={{ insetInlineStart: `${left}%`, insetBlockStart: `${(map.y(shown.value) / H) * 100}%` }} />
        {active !== null ? <span className="rt-tip" style={{ insetInlineStart: `clamp(4rem, ${left}%, calc(100% - 4rem))` }}><b>{format(shown.value)}</b>{when(shown.at)}</span> : null}
      </div>
      <figcaption className="rt-range">
        <span>{when(points[0]!.at)}</span>
        <span>{tx({ ru: "мин", en: "low", kk: "мин" })} {format(map.low)} · {tx({ ru: "макс", en: "high", kk: "макс" })} {format(map.high)}</span>
        <span>{when(points.at(-1)!.at)}</span>
      </figcaption>
      <table id={id} className="sr-only">
        <caption>{label}</caption>
        <tbody>{points.filter((_, index) => index % Math.ceil(points.length / 31) === 0 || index === points.length - 1).map((point) => <tr key={point.at}><th scope="row">{when(point.at)}</th><td>{format(point.value)}</td></tr>)}</tbody>
      </table>
    </figure>
  );
}
