import { useEffect, useState, type ReactNode } from "react";
import { FileArchive, FileAudio, FileCode, FileImage, FileSpreadsheet, FileText, FileVideo, X } from "lucide-react";
import { sizeLabel } from "@/components/yaronetic/upload-meter";
import { useLang, useTx } from "@/lib/lang";
import { cn } from "@/lib/utils";
import { ProgressRing } from "./progress-ring";
import "./file-tile.css";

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
export function FileFace({ name, mime = "", src, file, progress }: { name: string; mime?: string; src?: string | null; file?: File; progress?: number }) {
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
    {progress !== undefined ? <span className="ft-shade"><ProgressRing ratio={progress} label={name} /></span> : null}
  </span>;
}

export function FileTile({ name, mime, size, src, file, progress, href, download, onOpen, onRemove, className, children }: {
  name: string; mime?: string; size?: number; src?: string | null; file?: File; progress?: number;
  href?: string; download?: string; onOpen?: () => void; onRemove?: () => void; className?: string; children?: ReactNode;
}) {
  const tx = useTx();
  const lang = useLang();
  const body = <>
    <FileFace name={name} mime={mime} src={src} file={file} progress={progress} />
    <span className="ft-name">{name}</span>
    {size !== undefined ? <span className="ft-size">{sizeLabel(size, lang)}</span> : null}
  </>;
  return <span className={cn("ft", className)} title={name}>
    {href ? <a className="press ft-open" href={href} download={download} target={download ? undefined : "_blank"} rel="noreferrer">{body}</a>
      : onOpen ? <button type="button" className="press ft-open" onClick={onOpen}>{body}</button> : body}
    {onRemove ? <button type="button" className="press ft-drop" aria-label={`${tx({ ru: "Убрать файл", en: "Remove file", kk: "Файлды алып тастау" })}: ${name}`} onClick={onRemove}><span><X aria-hidden /></span></button> : null}
    {children}
  </span>;
}
