import "./file-tile.css";

const R = 22;
const LONG = 2 * Math.PI * R;

/** A circle that fills up, with the percentage inside. */
export function ProgressRing({ ratio, label }: { ratio: number; label: string }) {
  const done = Math.min(1, Math.max(0, Number.isFinite(ratio) ? ratio : 0));
  const percent = Math.round(done * 100);
  return <span className="ring" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
    <svg viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r={R} /><circle cx="26" cy="26" r={R} strokeDasharray={LONG} strokeDashoffset={LONG * (1 - done)} /></svg>
    <b>{percent}%</b>
  </span>;
}
