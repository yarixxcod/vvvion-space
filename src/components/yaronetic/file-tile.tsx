import { lazy, Suspense, useCallback, useEffect, useState, type ReactNode } from "react";
import { FileArchive, FileAudio, FileCode, FileImage, FileSpreadsheet, FileText, FileVideo, SlidersHorizontal, X } from "lucide-react";
import { sizeLabel } from "@/components/yaronetic/upload-meter";
import { forgetImageBlob, rememberImageBlob } from "@/lib/image-download";
import { useLang, useTx } from "@/lib/lang";
import { nativeView, viewable } from "@/lib/native-view";
import { editable, editPhoto } from "@/lib/photo/edit";
import { cn } from "@/lib/utils";
import { ProgressRing } from "./progress-ring";
import "./file-tile.css";

const FilePreview = lazy(() => import("./chat-file-preview"));

function extension(name: string) {
  const dot = name.lastIndexOf(".");
  return dot > 0 && name.length - dot <= 6 ? name.slice(dot + 1) : "";
}
function iconOf(name: string, mime: string) {
  const ext = extension(name).toLowerCase();
  if (mime.startsWith("image/")) return FileImage;
  if (mime.startsWith("video/")) return FileVideo;
  if (mime.startsWith("audio/")) return FileAudio;
  if (/^(zip|rar|7z|gz|tar|apk)$/.test(ext)) return FileArchive;
  if (/^(xlsx?|csv|tsv|ods)$/.test(ext)) return FileSpreadsheet;
  if (/^(jsx?|tsx?|json|html?|css|py|sh|go|rs|java|sql|ya?ml|xml)$/.test(ext)) return FileCode;
  return FileText;
}

/** The square face of a file: its picture, or its type. Used wherever files are shown. */
export function FileFace({ name, mime = "", src, file, progress, idle, onStop }: { name: string; mime?: string; src?: string | null; file?: File; progress?: number; idle?: boolean; onStop?: () => void }) {
  const [local, setLocal] = useState<string | null>(null);
  const [broken, setBroken] = useState(false);
  const type = mime || file?.type || "";
  useEffect(() => {
    if (!file || !file.type.startsWith("image/")) return;
    const url = URL.createObjectURL(file);
    setLocal(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const picture = src || local;
  const Icon = iconOf(name, type);
  return <span className="ft-box">
    {picture && !broken ? <img src={picture} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)} /> : <span className="ft-kind"><Icon aria-hidden /><span>{extension(name)}</span></span>}
    {progress !== undefined ? <span className="ft-shade"><ProgressRing ratio={progress} label={name} idle={idle} onCancel={onStop} /></span> : null}
  </span>;
}

export function FileTile({ name, mime, size, src, file, view, progress, idle, href, download, onOpen, onRemove, onEdit, className, children }: {
  name: string; mime?: string; size?: number; src?: string | null; file?: File; progress?: number; idle?: boolean;
  /** What a tap shows: an address, or the text itself. A picked file needs neither. */ view?: string | { text: string } | null;
  href?: string; download?: string; onOpen?: () => void; onRemove?: () => void; /** A photo that has not gone yet can be cut and coloured. */ onEdit?: (next: File) => void; className?: string; children?: ReactNode;
}) {
  const tx = useTx();
  const lang = useLang();
  const sending = progress !== undefined;
  const [shown, setShown] = useState<string | null>(null);
  const close = useCallback(() => setShown((url) => { if (url?.startsWith("blob:") && url !== view) { forgetImageBlob(url); URL.revokeObjectURL(url); } return null; }), [view]);
  const open = onOpen ?? (sending || href ? undefined : file || view
    ? () => {
      if (typeof view === "string") { if (!viewable(name) || !nativeView(name, view)) setShown(view); return; }
      const blob = file ?? new Blob([view ? view.text : ""], { type: mime?.startsWith("text/") ? mime : "text/plain" });
      const url = URL.createObjectURL(blob);
      rememberImageBlob(url, blob);
      setShown(url);
    }
    : undefined);
  const type = file?.type || mime || "";
  const edit = onEdit && !sending && editable({ type }) && (file || src) ? async () => {
    try {
      const from = file ?? new File([await (await fetch(src!)).blob()], name, { type });
      const next = await editPhoto(from);
      if (next) onEdit(next);
    } catch { /* the picture is no longer there */ }
  } : undefined;
  const body = <>
    <FileFace name={name} mime={mime} src={src} file={file} progress={progress} idle={idle} onStop={sending ? onRemove : undefined} />
    <span className="ft-name">{name}</span>
    {size !== undefined ? <span className="ft-size">{sending && idle ? tx({ ru: "Ждёт сеть", en: "No network", kk: "Желі күтуде" }) : sending ? `${Math.round(Math.min(1, progress) * 100)}% · ${sizeLabel(size, lang)}` : sizeLabel(size, lang)}</span> : null}
  </>;
  return <span className={cn("ft", className)} title={name}>
    {href ? <a className="press ft-open" href={href} download={download} target={download ? undefined : "_blank"} rel="noreferrer">{body}</a>
      : open ? <button type="button" className="press ft-open" onClick={open}>{body}</button> : body}
    {onRemove && sending ? <button type="button" className="press ft-stop" aria-label={`${tx({ ru: "Остановить загрузку", en: "Stop the upload", kk: "Жүктеуді тоқтату" })}: ${name}`} onClick={onRemove} />
    : onRemove ? <button type="button" className="press ft-drop" aria-label={`${tx({ ru: "Убрать файл", en: "Remove file", kk: "Файлды алып тастау" })}: ${name}`} onClick={onRemove}><span><X aria-hidden /></span></button> : null}
    {edit ? <button type="button" className="press ft-edit" aria-label={`${tx({ ru: "Обрезать и украсить", en: "Crop and adjust", kk: "Қию және безендіру" })}: ${name}`} onClick={() => void edit()}><span><SlidersHorizontal aria-hidden /></span></button> : null}
    {children}
    {shown ? <Suspense fallback={null}><FilePreview file={{ src: shown, download: shown }} label={name} onClose={close} /></Suspense> : null}
  </span>;
}
