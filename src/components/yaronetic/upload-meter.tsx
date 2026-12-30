import type { Lang } from "@/lib/i18n";
import { FileTile } from "./file-tile";

export type UploadView = {
  name: string;
  ratio: number;
  loaded: number;
  total: number;
  /** The file itself, so its picture is visible while it is on the way. */
  file?: File;
  /** The connection is gone; it goes on by itself. */
  idle?: boolean;
};

const UNITS = { ru: ["Б", "КБ", "МБ", "ГБ"], en: ["B", "KB", "MB", "GB"], kk: ["Б", "КБ", "МБ", "ГБ"] } as const;

export function sizeLabel(bytes: number, lang: Lang = "ru") {
  const [b, kb, mb, gb] = UNITS[lang];
  if (!Number.isFinite(bytes) || bytes < 0) return `0 ${b}`;
  if (bytes < 1024) return `${Math.round(bytes)} ${b}`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} ${kb}`;
  if (bytes >= 1000 * 1024 * 1024) return `${Number((bytes / 1024 ** 3).toFixed(1))} ${gb}`;
  const value = bytes / (1024 * 1024);
  return `${value >= 10 ? Math.round(value) : value.toFixed(1)} ${mb}`;
}

/** A file on its way: the same square tile with a filling circle; the cross stops it. */
export function UploadMeter({ view, onCancel }: { view: UploadView; onCancel?: () => void }) {
  return <FileTile name={view.name} size={view.total} file={view.file} progress={view.ratio} idle={view.idle} onRemove={onCancel} />;
}
