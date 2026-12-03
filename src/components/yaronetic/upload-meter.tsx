import { useLang } from "@/lib/lang";
import type { Lang } from "@/lib/i18n";

export type UploadView = {
  name: string;
  ratio: number;
  loaded: number;
  total: number;
  speed: number;
};

const UNITS = { ru: ["Б", "КБ", "МБ", "с", "из"], en: ["B", "KB", "MB", "s", "of"], kk: ["Б", "КБ", "МБ", "с", "/"] } as const;

export function sizeLabel(bytes: number, lang: Lang = "ru") {
  const [b, kb, mb] = UNITS[lang];
  if (!Number.isFinite(bytes) || bytes < 0) return `0 ${b}`;
  if (bytes < 1024) return `${Math.round(bytes)} ${b}`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} ${kb}`;
  const value = bytes / (1024 * 1024);
  return `${value >= 10 ? Math.round(value) : value.toFixed(1)} ${mb}`;
}

export function speedLabel(bytesPerSecond: number, lang: Lang = "ru") {
  return `${sizeLabel(bytesPerSecond, lang)}/${UNITS[lang][3]}`;
}

export function UploadMeter({ view }: { view: UploadView }) {
  const lang = useLang();
  const pct = Math.max(0, Math.min(100, Math.round((Number.isFinite(view.ratio) ? view.ratio : 0) * 100)));
  return (
    <div className="px-1 py-1">
      <div className="flex items-center justify-between gap-3 text-xs">
        <p className="min-w-0 truncate">{view.name}</p>
        <p className="shrink-0 tabular-nums text-muted">{pct}%</p>
      </div>
      <div
        className="mt-1.5 h-2 overflow-hidden rounded-full bg-subtle"
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={view.name}
      >
        <div className="h-full rounded-full bg-accent transition-[width] duration-150 ease-out" style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-1 text-xs tabular-nums text-faint">
        {sizeLabel(view.loaded, lang)} {UNITS[lang][4]} {sizeLabel(view.total, lang)} · {speedLabel(view.speed, lang)}
      </p>
    </div>
  );
}
