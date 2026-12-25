import { X } from "lucide-react";
import "./file-tile.css";

const R = 20;
const LONG = 2 * Math.PI * R;

/** A thin circle that fills up. Over a file it holds the stop button; on the page itself, the percentage. */
export function ProgressRing({ ratio, label, plain, idle, onCancel }: {
  ratio: number; label: string; /** On the page itself, not over a picture. */ plain?: boolean;
  /** Nothing measurable is happening: the start, the last confirmation, no network. */ idle?: boolean;
  onCancel?: () => void;
}) {
  const done = Math.min(1, Math.max(0, Number.isFinite(ratio) ? ratio : 0));
  const percent = Math.round(done * 100);
  const waiting = !plain && (idle || done === 0 || done === 1);
  return <span className="pgr" data-plain={plain || undefined} data-waiting={waiting || undefined}>
    <svg viewBox="0 0 44 44" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={waiting ? undefined : percent}>
      <circle cx="22" cy="22" r={R} /><circle cx="22" cy="22" r={R} strokeDasharray={LONG} strokeDashoffset={LONG * (1 - (waiting ? .22 : Math.max(.04, done)))} />
    </svg>
    {plain ? <b>{percent}%</b> : onCancel ? <X aria-hidden /> : null}
  </span>;
}
