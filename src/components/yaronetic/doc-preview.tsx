import { FriendlyErrorText } from "@/components/yaronetic/section-unavailable";
import { useEffect, useRef, useState } from "react";
import { FileText } from "lucide-react";
import { localFile } from "@/lib/image-download";
import { appHas } from "@/lib/app-bridge";
import { useTx } from "@/lib/lang";
import { PageLoader } from "@/components/yaronetic/page-loader";
import { officeKind, readOffice, type OfficeView } from "@/lib/files/office-preview";

const MAX = 30 * 1024 * 1024;

type View =
  | { type: "pdf"; url: string }
  | { type: "words"; text: string; pages?: number }
  | { type: "office"; office: OfficeView }
  | { type: "empty" };

export function DocPreview({
  name,
  src,
  headers,
  className = "",
}: {
  name: string;
  src: string;
  headers?: HeadersInit;
  className?: string;
}) {
  const tx = useTx();
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState("");
  const headerRef = useRef(headers);
  headerRef.current = headers;

  useEffect(() => {
    let dead = false;
    let url = "";
    const ctrl = new AbortController();
    setView(null);
    setError("");
    void (async () => {
      const local = localFile(src);
      const res = local ? new Response(local) : await fetch(src, { credentials: "same-origin", headers: headerRef.current, signal: ctrl.signal });
      if (!res.ok) throw new Error("Файл не открылся");
      const announced = Number(res.headers.get("content-length") || 0);
      if (announced > MAX) throw new Error("Слишком большой для превью. Его можно скачать.");
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (dead) return;
      if (bytes.length > MAX) throw new Error("Слишком большой для превью. Его можно скачать.");
      const pdf = officeKind(name) === "pdf" || (bytes.length >= 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46);
      if (pdf) {
        // Phones have no PDF viewer inside a page: show the words and a button that opens the file itself.
        if (navigator.pdfViewerEnabled === false) {
          const { documentText } = await import("@/lib/files/document-text");
          const read = documentText(name, bytes, "application/pdf");
          if (!dead) setView({ type: "words", text: read.text || read.problem || "", pages: read.pages });
          return;
        }
        const copy = new ArrayBuffer(bytes.byteLength);
        new Uint8Array(copy).set(bytes);
        url = URL.createObjectURL(new Blob([copy], { type: "application/pdf" }));
        setView({ type: "pdf", url });
        return;
      }
      const office = readOffice(name, bytes);
      setView(office ? { type: "office", office } : { type: "empty" });
    })().catch((err: unknown) => {
      if (!dead && !(err instanceof DOMException && err.name === "AbortError")) {
        setError(err instanceof Error ? err.message : "Файл не открылся");
      }
    });
    return () => {
      dead = true;
      ctrl.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [name, src]);

  if (error) return <p className="px-4 text-center text-sm"><FriendlyErrorText error={error} /></p>;
  if (!view) return <PageLoader compact />;
  if (view.type === "pdf") {
    return <iframe title={name} src={view.url} className={`h-full min-h-[70dvh] w-full rounded-2xl bg-white ${className}`} />;
  }
  // The Android app shows pages, pictures and tables of a document itself. It reads the file with the account of this page only.
  const pages = appHas("viewFile") && !localFile(src) && !Object.keys(headers ?? {}).length
    ? () => { if (!window.VvvionApp?.viewFile?.(src, name)) window.open(src, "_blank", "noreferrer"); } : null;
  const opener = pages ? (
    <button type="button" onClick={pages} className="press flex min-h-12 w-full shrink-0 items-center justify-center gap-2 rounded-2xl bg-accent px-4 text-sm font-medium text-accent-fg">
      <FileText className="size-5" aria-hidden />{tx({ ru: "Открыть с оформлением", en: "Open with its layout", kk: "Безендіруімен ашу" })}
    </button>
  ) : null;
  if (view.type === "words") {
    return (
      <div className={`flex max-h-full w-full flex-col gap-3 ${className}`}>
        {opener ?? <a href={src} target="_blank" rel="noreferrer" className="press flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-2xl bg-accent px-4 text-sm font-medium text-accent-fg">
          <FileText className="size-5" aria-hidden />{tx({ ru: "Открыть PDF", en: "Open the PDF", kk: "PDF ашу" })}{view.pages ? ` · ${view.pages} ${tx({ ru: "стр.", en: "p.", kk: "бет" })}` : ""}
        </a>}
        <pre className="min-h-0 flex-1 overflow-auto rounded-2xl bg-elev p-4 text-left font-sans text-sm whitespace-pre-wrap break-words">{view.text}</pre>
      </div>
    );
  }
  if (view.type === "empty") {
    return <p className="px-6 text-center text-sm">Превью для этого файла нет. Его можно скачать.</p>;
  }
  if (view.office.kind === "table") {
    return (
      <div className={`max-h-full w-full space-y-3 overflow-auto rounded-2xl bg-elev p-3 ${className}`}>
        {opener}
        <table className="w-full border-collapse text-left text-xs">
          <tbody>
            {view.office.rows.map((row, index) => (
              <tr key={index} className="border-b border-line">
                {row.map((cell, cellIndex) => (
                  <td key={cellIndex} className="px-2 py-1 align-top whitespace-pre-wrap">{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  return (
    <div className={`flex max-h-full w-full flex-col gap-3 ${className}`}>
      {opener}
      <pre className="min-h-0 w-full flex-1 overflow-auto rounded-2xl bg-elev p-4 text-left text-sm whitespace-pre-wrap">{view.office.text}</pre>
    </div>
  );
}
