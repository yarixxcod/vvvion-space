import * as Dialog from "@radix-ui/react-dialog";
import { Download, FileText, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { artifactPreview } from "@/lib/artifacts";
import { chatTarget } from "@/lib/chat-links";
import { officeKind } from "@/lib/files/office-preview";
import { readSiteAsset, siteNeighbours } from "@/lib/files/documents.fn";
import { pushBackLayer } from "@/lib/app-back";
import { localFile } from "@/lib/image-download";
import { useTx } from "@/lib/lang";
import { isRoundNote } from "@/lib/social/round-note";
import { DocPreview } from "./doc-preview";
import { PageLoader } from "./page-loader";
import { RoundNote } from "./round-note";
import { SitePreview } from "./site-preview";

const TEXT_LIMIT = 512_000;
const CODE = /\.(?:[cm]?js|jsx|tsx?|css|scss|jsonc?|ya?ml|xml|svg|ini|toml|sql|log|sh|py|rb|php|go|rs|java|kt|c|cpp|h|bat|ps1)$/i;
type FileKind = "markdown" | "html" | "text" | "document" | "image" | "audio" | "video" | "download";
type Preview = { name: string; kind: FileKind; text?: string; truncated?: boolean };

function nameOf(header: string | null, label: string) {
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(header || "")?.[1];
  try { if (encoded) return decodeURIComponent(encoded).slice(0, 180); } catch { /* use the plain name */ }
  return (/filename="?([^";]+)/i.exec(header || "")?.[1] || label).slice(0, 180);
}

function kindOf(name: string, mime: string): FileKind {
  if (/\.(?:md|mdx|markdown)$/i.test(name) || mime === "text/markdown") return "markdown";
  if (/\.html?$/i.test(name)) return "html";
  if (officeKind(name) || mime === "application/pdf") return "document";
  if (mime === "image/svg+xml" || CODE.test(name)) return "text";
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("audio/")) return "audio";
  if (mime.startsWith("text/") || /\.(?:txt|csv|tsv|srt|vtt)$/i.test(name)) return "text";
  return "download";
}

async function readText(body: ReadableStream<Uint8Array> | null) {
  const reader = body?.getReader();
  if (!reader) return { text: "", truncated: false };
  const decoder = new TextDecoder();
  let length = 0;
  let text = "";
  try {
    for (;;) {
      const row = await reader.read();
      if (row.done) return { text: text + decoder.decode(), truncated: false };
      const part = row.value.subarray(0, TEXT_LIMIT - length);
      text += decoder.decode(part, { stream: true });
      length += part.length;
      if (length === TEXT_LIMIT) return { text: text + decoder.decode(), truncated: true };
    }
  } finally {
    void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

function htmlPreview(text: string) {
  const template = document.createElement("template");
  template.innerHTML = text;
  // A page from someone else stays a page to read: it scrolls, but its scripts and links do nothing.
  template.content.querySelectorAll("a[href], area[href]").forEach(node => node.removeAttribute("href"));
  template.content.querySelectorAll("meta, link, base, script, iframe, frame, object, embed, form, svg, math").forEach(node => node.remove());
  return "<!doctype html><meta charset=utf-8>" +
    "<meta http-equiv=Content-Security-Policy content=\"default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'none'; base-uri 'none'\">" +
    template.innerHTML;
}

/** A file by the address of a published copy. */
const isPublished = (src: string) => { const query = new URL(src, "https://vvvion.space").searchParams; return query.has("s") || query.has("c"); };

/** Your own site opens exactly as from the Disk: with its styles, scripts and pages. */
export default function ChatFilePreview(props: { file: { src: string; download: string }; label: string; onClose: () => void }) {
  const tx = useTx();
  const own = /^\/api\/(disk|mega)\/([A-Za-z0-9_-]{8,80})/.exec(props.file.src);
  const maybeSite = Boolean(own && (/\.html?\s*$/i.test(props.label) || !/\.[a-z0-9]{2,5}\s*$/i.test(props.label)) && !isPublished(props.file.src));
  const [site, setSite] = useState<Awaited<ReturnType<typeof siteNeighbours>> | undefined>(maybeSite ? undefined : null);
  const storage = own?.[1] === "mega" ? "mega" as const : "disk" as const, id = own?.[2] ?? "";
  useEffect(() => {
    if (!maybeSite) return;
    let gone = false;
    siteNeighbours({ data: { storage, id } }).then(found => { if (!gone) setSite(found); }, () => { if (!gone) setSite(null); });
    return () => { gone = true; };
  }, [maybeSite, storage, id]);
  if (!site) return site === undefined ? null : <FileSheet {...props} />;
  return createPortal(<SitePreview name={site.name} entry={site.entry} onClose={props.onClose}
    actions={<a href={props.file.download} download={site.entry} aria-label={tx({ru:"Скачать",en:"Download",kk:"Жүктеу"})} className="press grid size-11 shrink-0 place-items-center rounded-xl text-muted"><Download className="size-5" /></a>}
    load={async () => site.files.map(file => ({
      path: file.name, mime: file.mime, bytes: file.bytes, url: `/api/${storage}/${file.id}`,
      read: async () => Uint8Array.from(atob((await readSiteAsset({ data: { storage, id: file.id } })).data), char => char.charCodeAt(0)),
    }))} />, document.body);
}

function FileSheet({ file, label, onClose }: {
  file: { src: string; download: string };
  label: string;
  onClose: () => void;
}) {
  const tx = useTx();
  const [preview, setPreview] = useState<Preview>();
  const [source, setSource] = useState(false);
  useEffect(() => pushBackLayer(onClose), [onClose]);
  const name = preview?.name || label;
  const title = isRoundNote(name, "video/") ? tx({ ru: "Видеосообщение", en: "Video message", kk: "Бейнехабар" }) : name;
  return <Dialog.Root open onOpenChange={open => { if (!open) onClose(); }}>
    <Dialog.Portal>
      <Dialog.Overlay className="vv-sheet-scrim fixed inset-0 z-[90]" />
      <Dialog.Content className="vv-sheet fixed inset-x-0 bottom-0 z-[91] mx-auto flex h-[88dvh] w-full max-w-4xl flex-col overflow-hidden border border-line bg-elev text-fg shadow-xl sm:inset-x-5 sm:bottom-auto sm:top-1/2 sm:h-[min(82dvh,52rem)] sm:-translate-y-1/2 sm:rounded-[2rem]" aria-describedby={undefined}>
        <header className="flex items-center gap-2 border-b border-line px-3 py-2 sm:px-5">
          <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-accent/10 text-accent"><FileText className="size-5" /></span>
          <Dialog.Title className="min-w-0 flex-1 truncate text-sm font-semibold sm:text-base">{title}</Dialog.Title>
          {preview?.kind === "html" && <button className="press rounded-xl border border-line px-2 py-2 text-xs" onClick={() => setSource(value => !value)}>
            {source ? tx({ru:"Превью",en:"Preview",kk:"Алдын ала қарау"}) : tx({ru:"Код",en:"Source",kk:"Код"})}
          </button>}
          <a href={file.download} download={name} aria-label={tx({ru:"Скачать",en:"Download",kk:"Жүктеу"})} className="press grid size-10 shrink-0 place-items-center rounded-2xl bg-accent/10 text-accent"><Download className="size-5" /></a>
          <Dialog.Close aria-label={tx({ru:"Закрыть",en:"Close",kk:"Жабу"})} className="press grid size-10 shrink-0 place-items-center rounded-2xl bg-bg"><X className="size-5" /></Dialog.Close>
        </header>
        <FileBody src={file.src} label={label} source={source} published={isPublished(file.src)} onReady={setPreview} className="min-h-0 flex-1 overflow-auto bg-bg p-4 sm:p-6" />
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}

/** What a file looks like, by its kind. [published]: the author gave it out by a link, so a presentation runs in a sealed frame: no cookies, no account, no address of this site. */
export function FileBody({ src, label, source = false, published = false, onReady, className }: { src: string; label: string; source?: boolean; published?: boolean; onReady?: (preview: Preview) => void; className?: string }) {
  const tx = useTx();
  const [preview, setPreview] = useState<Preview>();
  const [failed, setFailed] = useState(false);
  const told = useRef(onReady);
  told.current = onReady;
  useEffect(() => {
    const ready = (next: Preview) => { setPreview(next); told.current?.(next); };
    const controller = new AbortController();
    const local = localFile(src);
    const fetchFile = (init?: RequestInit) => local ? Promise.resolve(new Response(local)) : fetch(src, {
      credentials: "same-origin", signal: controller.signal, redirect: "error", ...init,
    });
    void (async () => {
      const metadata = await fetchFile({ headers: { Range: "bytes=0-0" } });
      if (!metadata.ok && metadata.status !== 416) throw new Error("unavailable");
      const name = nameOf(metadata.headers.get("content-disposition"), label);
      const mime = (metadata.headers.get("content-type") || "").split(";")[0];
      const kind = kindOf(name, mime);
      if (kind === "markdown" || kind === "html" || kind === "text") {
        const response = metadata.status === 200 ? metadata : await fetchFile();
        if (response !== metadata) void metadata.body?.cancel().catch(() => undefined);
        if (!response.ok) throw new Error("unavailable");
        const result = await readText(response.body);
        if (!controller.signal.aborted) ready({ name, kind, ...result });
        return;
      }
      void metadata.body?.cancel().catch(() => undefined);
      if (!controller.signal.aborted) ready({ name, kind });
    })().catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, [src, label]);

  const title = preview?.name || label;
  const mediaError = () => setFailed(true);
  return <div className={className}>
          {failed ? <p role="status" className="rounded-2xl border border-line bg-elev p-4 text-sm text-muted">{tx({ru:"Файл не открылся. Проверьте доступ или скачайте его.",en:"The file could not be opened. Check your access or download it.",kk:"Файл ашылмады. Рұқсатты тексеріңіз немесе файлды жүктеңіз."})}</p>
          : !preview ? <PageLoader compact />
          : preview.kind === "document" ? <DocPreview name={title} src={src} className="h-full" />
          : preview.kind === "image" ? <img src={src} alt={title} onError={mediaError} className="mx-auto max-h-full max-w-full rounded-2xl object-contain" />
          : preview.kind === "video" && isRoundNote(title, "video/") ? <div className="rn-alone"><RoundNote src={src} name={title} /></div>
          : preview.kind === "video" ? <video src={src} controls playsInline onError={mediaError} className="mx-auto max-h-full w-full rounded-2xl" />
          : preview.kind === "audio" ? <audio src={src} controls onError={mediaError} className="mx-auto w-full max-w-xl" />
          : preview.kind === "markdown" ? <div className="prose-y mx-auto max-w-3xl break-words"><ReactMarkdown skipHtml remarkPlugins={[remarkGfm]} components={{
            img: ({alt}) => <span>{alt}</span>,
            a: ({href,children}) => {
              const target = chatTarget(href, window.location.origin);
              return target ? <a href={target.href} rel="noreferrer noopener">{children}</a> : <span>{children}</span>;
            },
          }}>{preview.text}</ReactMarkdown></div>
          : preview.kind === "html" && !source && !preview.truncated ? <iframe title={title} sandbox={published ? "allow-scripts" : ""} referrerPolicy="no-referrer" srcDoc={published ? artifactPreview("html", preview.text || "") : htmlPreview(preview.text || "")} className="h-full min-h-72 w-full rounded-2xl bg-white" />
          : preview.kind === "text" || preview.kind === "html" ? <pre className="overflow-auto rounded-2xl border border-line bg-elev p-4 text-sm whitespace-pre-wrap break-words">{preview.text}</pre>
          : <p className="rounded-2xl border border-line bg-elev p-4 text-sm text-muted">{tx({ru:"Этот формат можно скачать.",en:"This format is available to download.",kk:"Бұл форматты жүктеуге болады."})}</p>}
          {preview?.truncated && <p className="mt-4 text-sm text-muted">{tx({ru:"Показано начало файла. Скачайте его, чтобы открыть целиком.",en:"Showing the beginning. Download the file for the full contents.",kk:"Файлдың басы көрсетілді. Толық нұсқасын жүктеңіз."})}</p>}
  </div>;
}
