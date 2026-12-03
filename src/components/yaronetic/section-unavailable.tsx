import { Component, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { CloudOff, Frown, RotateCw, X } from "lucide-react";
import { toast, useSonner } from "sonner";
import { useTx } from "@/lib/lang";
import { isNetworkError } from "@/lib/load-error";

export function SectionUnavailable({ retry, dismiss, network = true }: {
  retry?: () => void;
  dismiss?: () => void;
  network?: boolean;
}) {
  const tx = useTx();
  return (
    <div className="grid min-h-52 flex-1 place-items-center px-4 py-8 text-center text-fg">
      <div className="relative w-full max-w-sm rounded-[2rem] border border-line bg-elev px-5 py-7 shadow-[var(--shadow)] sm:px-7" role="status">
        {dismiss ? <button type="button" className="press absolute top-3 right-3 grid size-9 place-items-center rounded-full text-muted"
          aria-label={tx({ ru: "Закрыть", en: "Close", kk: "Жабу" })} onClick={dismiss}>
          <X className="size-4" aria-hidden="true" />
        </button> : null}
        <div className="relative mx-auto mb-4 grid size-[4.25rem] place-items-center rounded-[1.4rem] border border-accent/25 bg-accent/10 text-accent motion-safe:animate-[vv-connection-bob_4s_ease-in-out_infinite]" aria-hidden="true">
          <Frown className="size-9" strokeWidth={1.5} />
          <span className="absolute -right-2 -bottom-1 grid size-7 place-items-center rounded-full border border-line bg-elev text-muted">
            <CloudOff className="size-3.5" />
          </span>
        </div>
        <h2 className="font-serif text-2xl tracking-tight">{tx({ ru: "Раздел немного устал", en: "This section needs a moment", kk: "Бөлімге аздап уақыт керек" })}</h2>
        <p className="mx-auto mt-2 max-w-[27ch] text-sm text-muted">{network ? tx({
          ru: "Связь прервалась. Можно попробовать ещё раз.",
          en: "The connection dropped. You can try again.",
          kk: "Байланыс үзілді. Қайта көріңіз.",
        }) : tx({ ru: "Раздел сейчас недоступен. Попробуйте ещё раз.", en: "This section is unavailable. Try again.", kk: "Бөлім қазір қолжетімсіз. Қайта көріңіз." })}</p>
        {retry ? <button type="button" className="press mt-5 inline-flex h-10 items-center gap-2 rounded-xl bg-accent px-4 text-sm font-medium text-accent-fg" onClick={retry}>
          <RotateCw className="size-3.5" aria-hidden="true" />{tx({ ru: "Повторить", en: "Try again", kk: "Қайталау" })}
        </button> : null}
      </div>
    </div>
  );
}

export class SectionBoundary extends Component<{ children: ReactNode }, { failed: boolean; network: boolean }> {
  state = { failed: false, network: false };
  static getDerivedStateFromError(error: unknown) { return { failed: true, network: isNetworkError(error) }; }

  render() {
    return this.state.failed
      ? <SectionUnavailable network={this.state.network} retry={() => this.setState({ failed: false })} />
      : this.props.children;
  }
}

const NETWORK_NOTICE = "vvvion:network-notice";

export function FriendlyErrorText({ error }: { error: string }) {
  const tx = useTx();
  const network = isNetworkError(error);
  useEffect(() => {
    if (network) window.dispatchEvent(new Event(NETWORK_NOTICE));
  }, [network]);
  return network ? tx({ ru: "Не удалось связаться с сервером.", en: "Could not reach the server.", kk: "Сервермен байланысу мүмкін болмады." }) : error;
}

/** Existing action toasts can surface rejected fetches without breaking the active form or route. */
export function NetworkNotices() {
  const { toasts } = useSonner();
  const [notice, setNotice] = useState<number>(0);
  const seen = useRef(new Set<string | number>());
  useLayoutEffect(() => {
    const show = () => setNotice(Date.now());
    window.addEventListener(NETWORK_NOTICE, show);
    return () => window.removeEventListener(NETWORK_NOTICE, show);
  }, []);
  useLayoutEffect(() => {
    const next = new Set(toasts.map((item) => item.id));
    let found = false;
    for (const item of toasts) {
      if (seen.current.has(item.id) || !(isNetworkError(item.title) || isNetworkError(item.description))) continue;
      toast.dismiss(item.id);
      found = true;
    }
    seen.current = next;
    if (found) setNotice(Date.now());
  }, [toasts]);
  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(0), 6500);
    return () => window.clearTimeout(timeout);
  }, [notice]);
  if (!notice) return null;
  return <div className="pointer-events-none fixed inset-0 z-[160] grid place-items-center">
    <div className="pointer-events-auto">
      <SectionUnavailable dismiss={() => setNotice(0)} />
    </div>
  </div>;
}
