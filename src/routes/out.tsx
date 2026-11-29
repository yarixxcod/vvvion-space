import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ArrowUpRight, ShieldCheck } from "lucide-react";
import { chatTarget } from "@/lib/chat-links";
import { useLang } from "@/lib/lang";
import { ui } from "@/lib/i18n";
export const Route = createFileRoute("/out")({
  validateSearch: (search: Record<string, unknown>) => ({
    url: typeof search.url === "string" ? search.url : "",
  }),
  head: () => ({
    meta: [{ title: "VVVion · Внешняя ссылка" }, { name: "robots", content: "noindex, nofollow" }],
  }),
  component: Outbound,
});
export function Outbound() {
  const { url } = Route.useSearch();
  const target = chatTarget(url);
  const [left, setLeft] = useState(5);
  const lang = useLang();
  useEffect(() => {
    setLeft(5);
    const end = Date.now() + 5000;
    const timer = window.setInterval(() => {
      const seconds = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      setLeft(seconds);
      if (!seconds) window.clearInterval(timer);
    }, 200);
    return () => window.clearInterval(timer);
  }, [url]);
  return (
    <main className="grid min-h-dvh place-items-center bg-bg p-4">
      <section className="w-full max-w-md rounded-3xl border border-line bg-elev p-5 shadow-[var(--shadow)]">
        <span className="grid size-14 place-items-center rounded-2xl bg-accent/10 text-accent">
          <ShieldCheck className="size-7" />
        </span>
        <p className="mt-4 text-xs tracking-widest text-accent">VVVION SPACE</p>
        <h1 className="mt-2 text-xl font-semibold">{ui(lang, "externalTitle")}</h1>
        <p className="mt-3 text-sm leading-6 text-muted">{ui(lang, "externalNote")}</p>
        <p className="mt-4 break-all rounded-2xl border border-line bg-bg p-3 text-sm" dir="ltr">
          {target?.url || ui(lang, "externalInvalid")}
        </p>
        <div className="mt-5 grid grid-cols-2 gap-2">
          <button
            type="button"
            className="press flex min-h-12 items-center justify-center rounded-2xl border border-line px-3 text-sm"
            onClick={() =>
              window.history.length > 1 ? window.history.back() : window.location.assign("/")
            }
          >
            {ui(lang, "composerBack")}
          </button>
          {target ? (
            <a
              href={left ? undefined : target.internal ? target.href : target.url}
              aria-disabled={left > 0}
              tabIndex={left ? -1 : 0}
              rel="noreferrer noopener nofollow"
              className={
                "press flex min-h-12 items-center justify-center gap-1 rounded-2xl bg-accent px-3 text-sm font-medium text-accent-fg " +
                (left ? "opacity-50" : "")
              }
            >
              {left ? (
                `${ui(lang, "externalWait")} ${left}`
              ) : (
                <>
                  {ui(lang, "externalContinue")}
                  <ArrowUpRight className="size-4" />
                </>
              )}
            </a>
          ) : null}
        </div>
      </section>
    </main>
  );
}
