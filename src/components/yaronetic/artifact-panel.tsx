import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowUp, Bookmark, BookmarkCheck, ChevronLeft, ChevronRight, Copy, Download, Maximize2, Minimize2, X } from "lucide-react";
import { toast } from "sonner";
import { downloadChatFile } from "@/lib/ai/chat-markdown-export";
import { artifactFileName, artifactPreview, type Artifact } from "@/lib/artifacts";
import { pushBackLayer } from "@/lib/app-back";
import { copyText } from "@/lib/copy-text";
import { useTx } from "@/lib/lang";
import { saveArtifact } from "@/lib/social/saved-artifacts";
import { cn } from "@/lib/utils";
import { Markdown } from "./markdown";
import "./artifacts.css";

const MIME = { html: "text/html", svg: "image/svg+xml", document: "text/markdown", code: "text/plain", file: "application/octet-stream" };

export function ArtifactPanel({ artifact, startVersion, canSave, saved, onSaved, onClose, onRevise, reviseLabel, docked = false }: {
  artifact: Artifact;
  startVersion?: number;
  canSave: boolean;
  saved?: boolean;
  onSaved?: () => void;
  onClose: () => void;
  onRevise?: (wish: string) => void;
  reviseLabel?: string;
  /** Beside the chat on wide screens; a full-screen layer otherwise. */
  docked?: boolean;
}) {
  const tx = useTx();
  const last = artifact.versions.length - 1;
  const [picked, setPicked] = useState(startVersion ?? last);
  const version = Math.min(picked, last);
  const [view, setView] = useState<"preview" | "code">(artifact.kind === "code" ? "code" : "preview");
  const [wide, setWide] = useState(false);
  const [busy, setBusy] = useState(false);
  const [kept, setKept] = useState(Boolean(saved));
  const [wish, setWish] = useState("");
  const root = useRef<HTMLElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  const code = artifact.versions[version].code;

  // A finished revision opens by itself, unless an older version is being read.
  const seen = useRef(last);
  useEffect(() => {
    if (last > seen.current) {
      setPicked((current) => (current >= seen.current ? last : current));
      setKept(false);
    }
    seen.current = last;
  }, [last]);

  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    root.current?.focus({ preventScroll: true });
    const pop = pushBackLayer(() => close.current());
    return () => {
      pop();
      before?.focus({ preventScroll: true });
    };
  }, []);

  async function keep() {
    if (busy) return;
    setBusy(true);
    try {
      await saveArtifact({ data: { key: artifact.key, title: artifact.title, kind: artifact.kind, lang: artifact.lang, chatId: artifact.chatId, versions: artifact.versions, auto: false } });
      setKept(true);
      onSaved?.();
      toast(tx({ ru: "Сохранено в артефактах", en: "Saved to artifacts", kk: "Артефактілерге сақталды" }));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : tx({ ru: "Не удалось сохранить", en: "Couldn’t save", kk: "Сақталмады" }));
    } finally {
      setBusy(false);
    }
  }

  function revise(event: FormEvent) {
    event.preventDefault();
    if (!wish.trim() || !onRevise) return;
    onRevise(wish.trim());
    setWish("");
  }

  const tab = (id: "preview" | "code", label: string) => (
    <button type="button" className="press" aria-pressed={view === id} onClick={() => setView(id)}>{label}</button>
  );
  return (
    <section ref={root} tabIndex={-1} role={docked ? "region" : "dialog"} aria-label={artifact.title}
      className={cn("ap", docked && "ap-docked", wide && "ap-wide")}
      onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); onClose(); } }}>
      <header className="ap-head">
        <h2 title={artifact.title}>{artifact.title}</h2>
        {canSave ? (
          <button type="button" className="press ap-icon" disabled={busy || kept} onClick={() => void keep()}
            aria-label={kept ? tx({ ru: "Сохранено", en: "Saved", kk: "Сақталған" }) : tx({ ru: "Сохранить", en: "Save", kk: "Сақтау" })}>
            {kept ? <BookmarkCheck aria-hidden /> : <Bookmark aria-hidden />}
          </button>
        ) : null}
        <button type="button" className="press ap-icon" onClick={() => void copyText(code)} aria-label={tx({ ru: "Скопировать код", en: "Copy code", kk: "Кодты көшіру" })}><Copy aria-hidden /></button>
        <button type="button" className="press ap-icon" onClick={() => downloadChatFile(artifactFileName(artifact), code, MIME[artifact.kind])} aria-label={tx({ ru: "Скачать", en: "Download", kk: "Жүктеп алу" })}><Download aria-hidden /></button>
        {docked ? <button type="button" className="press ap-icon ap-expand" aria-pressed={wide} onClick={() => setWide((value) => !value)} aria-label={tx({ ru: "На весь экран", en: "Full screen", kk: "Толық экран" })}>{wide ? <Minimize2 aria-hidden /> : <Maximize2 aria-hidden />}</button> : null}
        <button type="button" className="press ap-icon" onClick={onClose} aria-label={tx({ ru: "Закрыть", en: "Close", kk: "Жабу" })}><X aria-hidden /></button>
      </header>
      {artifact.kind !== "code" || last > 0 ? (
        <div className="ap-bar">
          {artifact.kind !== "code" ? <div className="ap-tabs" role="group">{tab("preview", tx({ ru: "Просмотр", en: "Preview", kk: "Көру" }))}{tab("code", tx({ ru: "Код", en: "Code", kk: "Код" }))}</div> : null}
          {last > 0 ? (
            <div className="ap-versions">
              <button type="button" className="press ap-icon" disabled={version === 0} onClick={() => setPicked(version - 1)} aria-label={tx({ ru: "Предыдущая версия", en: "Previous version", kk: "Алдыңғы нұсқа" })}><ChevronLeft aria-hidden /></button>
              <span aria-live="polite">{tx({ ru: "Версия", en: "Version", kk: "Нұсқа" })} {version + 1}/{last + 1}</span>
              <button type="button" className="press ap-icon" disabled={version === last} onClick={() => setPicked(version + 1)} aria-label={tx({ ru: "Следующая версия", en: "Next version", kk: "Келесі нұсқа" })}><ChevronRight aria-hidden /></button>
            </div>
          ) : null}
        </div>
      ) : null}
      <div className="ap-body">
        {view === "code" ? <pre tabIndex={0}><code>{code}</code></pre>
          : artifact.kind === "document" ? <div className="ap-doc" tabIndex={0}><Markdown text={code} /></div>
          // Generated pages run in an opaque origin: no cookies, storage or access to the site.
          : <iframe key={`${artifact.key}:${version}`} title={artifact.title} sandbox={artifact.kind === "html" ? "allow-scripts" : ""} referrerPolicy="no-referrer" srcDoc={artifactPreview(artifact.kind, code)} />}
      </div>
      {onRevise ? (
        <form className="ap-revise" onSubmit={revise}>
          <input value={wish} maxLength={2_000} onChange={(event) => setWish(event.target.value)}
            aria-label={reviseLabel ?? tx({ ru: "Что изменить", en: "What to change", kk: "Нені өзгерту керек" })}
            placeholder={reviseLabel ?? tx({ ru: "Что изменить?", en: "What should change?", kk: "Нені өзгерту керек?" })} />
          <button type="submit" className="press" disabled={!wish.trim()} aria-label={tx({ ru: "Отправить", en: "Send", kk: "Жіберу" })}><ArrowUp aria-hidden /></button>
        </form>
      ) : null}
    </section>
  );
}
