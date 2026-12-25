import { useEffect, useRef, useState } from "react";
import { Download, FileArchive, FileAudio, FileCode, FileSpreadsheet, FileText } from "lucide-react";
import { toast } from "sonner";
import { ProgressRing } from "@/components/yaronetic/progress-ring";
import { sizeLabel } from "@/components/yaronetic/upload-meter";
import { copyText } from "@/lib/copy-text";
import { localFile } from "@/lib/image-download";
import { useLang, useTx } from "@/lib/lang";
import { peekCircleFile } from "@/lib/social/circle-desk";
import { peekable } from "@/lib/social/circle-desk-core";
import type { FileMeta } from "@/lib/social/messenger";

const peeks = new Map<string, Promise<string | null>>();
function peek(id: string) {
  const known = peeks.get(id);
  if (known) return known;
  const job = peekCircleFile({ data: id }).then((row) => row.text).catch(() => { peeks.delete(id); return null; });
  if (peeks.size > 200) peeks.delete(peeks.keys().next().value!);
  peeks.set(id, job);
  return job;
}

function kindOf(name: string) {
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 && name.length - dot <= 6 ? name.slice(dot + 1).toLowerCase() : "";
  if (ext === "pdf") return { ext, kind: "pdf", Icon: FileText };
  if (/^(zip|rar|7z|gz|tar|apk)$/.test(ext)) return { ext, kind: "archive", Icon: FileArchive };
  if (/^(xlsx?|csv|tsv|ods)$/.test(ext)) return { ext, kind: "sheet", Icon: FileSpreadsheet };
  if (/^(mp3|m4a|wav|flac|aac)$/.test(ext)) return { ext, kind: "audio", Icon: FileAudio };
  if (peekable(name, "") && !/^(txt|md)$/.test(ext)) return { ext, kind: "code", Icon: FileCode };
  return { ext, kind: "text", Icon: FileText };
}

/** A file in a conversation: its type, size and first lines, with a button that saves it. */
export function RoomFileCard({ file, progress, idle, onStop, onOpen, onSave, loadText }: {
  file: FileMeta; progress?: number; idle?: boolean; onStop?: () => void;
  onOpen: () => void; onSave: () => Promise<void>;
  /** Address of the whole file, for copying its text. */ loadText: () => Promise<string>;
}) {
  const tx = useTx();
  const lang = useLang();
  const root = useRef<HTMLDivElement>(null);
  const [head, setHead] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const local = file.id.startsWith("local-");
  const readable = peekable(file.name, file.mime);
  const { ext, kind, Icon } = kindOf(file.name);
  useEffect(() => {
    if (!readable || local || !root.current) return;
    let live = true;
    const seen = new IntersectionObserver((rows) => {
      if (!rows.some((row) => row.isIntersecting)) return;
      seen.disconnect();
      void peek(file.id).then((text) => { if (live) setHead(text); });
    }, { rootMargin: "200px" });
    seen.observe(root.current);
    return () => { live = false; seen.disconnect(); };
  }, [file.id, readable, local]);

  async function save() {
    if (busy) return;
    setBusy(true);
    try { await onSave(); } finally { setBusy(false); }
  }
  async function copy() {
    try {
      const url = await loadText();
      const text = await localFile(url)?.text();
      if (text === undefined) throw new Error("file");
      await copyText(text);
    } catch { toast.error(tx({ ru: "Файл не открывается", en: "Could not open the file", kk: "Файлды ашу мүмкін болмады" })); }
  }

  const sending = progress !== undefined;
  const info = sending
    ? idle ? tx({ ru: "Ждёт сеть", en: "No network", kk: "Желі күтуде" }) : `${Math.round(Math.min(1, progress) * 100)}% · ${sizeLabel(file.size, lang)}`
    : [sizeLabel(file.size, lang), ext.toUpperCase()].filter(Boolean).join(" · ");
  const open = tx({ ru: "Открыть", en: "Open", kk: "Ашу" });
  return <div ref={root} className="fc" data-room-file>
    <div className="fc-row">
      <span className="fc-kind" data-kind={kind} aria-hidden="true"><Icon />{ext}</span>
      <button type="button" className="press fc-open" disabled={sending || local} onClick={onOpen} aria-label={`${open}: ${file.name}`} title={file.name}>
        <span className="fc-name">{file.name}</span>
        <span className="fc-info ms-mono">{info}</span>
      </button>
      {sending ? <button type="button" className="press fc-get" onClick={onStop} aria-label={`${tx({ ru: "Остановить загрузку", en: "Stop the upload", kk: "Жүктеуді тоқтату" })}: ${file.name}`}>
        <ProgressRing ratio={progress} idle={idle} label={file.name} onCancel={onStop} />
      </button> : local ? null : <button type="button" className="press fc-get" disabled={busy} onClick={() => void save()} aria-label={`${tx({ ru: "Скачать", en: "Download", kk: "Жүктеу" })}: ${file.name}`}>
        {busy ? <ProgressRing ratio={0} idle label={file.name} /> : null}<Download aria-hidden />
      </button>}
    </div>
    {head && !sending ? <>
      <pre className="fc-code" data-no-swipe>{head.split("\n").map((line, index) => <span key={index} data-note={/^\s*(#|\/\/|--|;)/.test(line) || undefined}>{line}{"\n"}</span>)}</pre>
      <div className="fc-acts">
        <button type="button" className="press" data-main onClick={() => void copy()}>{tx({ ru: "Копировать", en: "Copy", kk: "Көшіру" })}</button>
        <button type="button" className="press" onClick={onOpen}>{open}</button>
      </div>
    </> : null}
  </div>;
}
