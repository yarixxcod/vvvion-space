import { useLang } from "@/lib/lang";
import { ui } from "@/lib/i18n";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ComponentProps } from "react";
import { Globe, Link2 } from "lucide-react";
import { chatFileTarget, chatTarget, textLinks } from "@/lib/chat-links";
import type { LinkPreview } from "@/lib/link-preview-meta";
const ChatFilePreview = lazy(() => import("./chat-file-preview"));
export function ChatLink({ href, children, onClick, ...props }: ComponentProps<"a">) {
  const [preview, setPreview] = useState(false);
  const close = useCallback(() => setPreview(false), []);
  const origin = typeof window === "undefined" ? "https://vvvion.space" : window.location.origin;
  const link = chatTarget(href, origin);
  const file = chatFileTarget(href, origin);
  if (!link) return <span>{children}</span>;
  const label = typeof children === "string" ? children : Array.isArray(children) ? children.filter(value => typeof value === "string").join("") : "";
  return (
    <>
      <a {...props} href={link.href} target={undefined} rel="noreferrer noopener nofollow" onClick={event => {
        onClick?.(event);
        if (!file || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || props.download) return;
        event.preventDefault();
        setPreview(true);
      }}>
        {children}
      </a>
      {preview && file && <Suspense fallback={null}><ChatFilePreview file={file} label={label || "VVVion"} onClose={close} /></Suspense>}
    </>
  );
}
export function LinkText({ text }: { text: string }) {
  const matches = [...text.matchAll(/https?:\/\/[^\s<>"`]+/gi)];
  let offset = 0;
  return (
    <>
      {matches.map((match, i) => {
        const start = match.index!,
          raw = match[0],
          url = textLinks(raw)[0] || raw;
        const before = text.slice(offset, start);
        offset = start + url.length;
        return (
          <span key={i}>
            {before}
            <ChatLink
              href={url}
              className="underline decoration-current/40 underline-offset-2 break-all"
            >
              {url}
            </ChatLink>
          </span>
        );
      })}
      {text.slice(offset)}
    </>
  );
}
function Preview({ url }: { url: string }) {
  const lang = useLang();
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [data, setData] = useState<LinkPreview | null>(null);
  const [loading, setLoading] = useState(false);
  const target = useMemo(() => chatTarget(url), [url]);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    if (!("IntersectionObserver" in window)) {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "120px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!visible || !target || target.internal) return;
    const ctrl = new AbortController();
    setLoading(true);
    void fetch("/api/link-preview?url=" + encodeURIComponent(target.url), { signal: ctrl.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((value) => {
        if (!ctrl.signal.aborted && value && typeof value.title === "string") setData(value);
      })
      .catch(() => {})
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, [visible, target]);
  if (!target) return null;
  const title = data?.title || (target.internal ? "VVVion Space" : target.host);
  return (
    <div
      ref={ref}
      className="not-prose mt-2 max-w-full overflow-hidden rounded-2xl border border-current/15 bg-bg/40 text-fg"
      data-link-preview
    >
      <ChatLink href={url} className="block no-underline">
        <div className="flex min-w-0 gap-3 p-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent/10 text-accent">
            {target.internal ? <Link2 className="size-5" /> : <Globe className="size-5" />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[10px] font-medium tracking-wide text-muted uppercase">
              {target.host}
            </span>
            <span className="mt-0.5 line-clamp-2 block text-sm font-medium">{title}</span>
            {data?.description ? (
              <span className="mt-1 line-clamp-2 block text-xs text-muted">{data.description}</span>
            ) : null}
            {loading ? (
              <span
                className="mt-2 block h-1 w-16 animate-pulse rounded-full bg-accent/40"
                aria-label={ui(lang, "previewLoading")}
              />
            ) : null}
          </span>
        </div>
        {data?.image ? (
          <img
            src={"/api/link-preview?image=" + encodeURIComponent(data.image)}
            alt=""
            loading="lazy"
            className="max-h-44 w-full object-cover"
            onError={(event) => {
              event.currentTarget.hidden = true;
            }}
          />
        ) : null}
      </ChatLink>
    </div>
  );
}
export function LinkPreviews({ text }: { text: string }) {
  return (
    <>
      {textLinks(text).map((url) => (
        <Preview key={url} url={url} />
      ))}
    </>
  );
}
