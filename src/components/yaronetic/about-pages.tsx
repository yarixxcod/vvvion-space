import { AboutGuide } from "./about-guide";
import { useEffect, useState, type ReactNode } from "react";
import { BackButton } from "@/components/yaronetic/back-button";
import { markReleaseRead } from "@/lib/release";
import { RELEASE_HISTORY_URL, releaseCommitUrl, type ReleaseCommit, type ReleaseFeed } from "@/lib/release-commits";
import { fetchReleaseCommits } from "@/lib/release-remote";
import { PageLoader } from "@/components/yaronetic/page-loader";
import { PLACES, absoluteUrl, placePath } from "@/lib/places";
import { ShareLink } from "@/components/yaronetic/public-page";
import { aboutCopy, fill, placeCopy, ui, type Lang } from "@/lib/i18n";
import { desktopSystem, isApp, isDesktop } from "@/lib/app-bridge";
import { useLang } from "@/lib/lang";
import { faqJsonLd } from "@/lib/seo";

export function AboutBody() {
  const lang = useLang();
  const copy = aboutCopy(lang);
  useEffect(() => {
    if (window.location.hash !== "#journal") return;
    const target = document.getElementById("journal");
    target?.scrollIntoView({ block: "start" });
  }, []);
  return (
    <>
      <AboutGuide />
      {copy.blocks.map((block) => (
        <Block key={block.title} title={block.title}>
          {block.paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
        </Block>
      ))}
      <Journal lang={lang} />
      <Block title={ui(lang, "addresses")}>
        <p>{ui(lang, "addressLead")}</p>
        <ul className="space-y-2">
          {PLACES.map((place) => {
            const item = placeCopy(place.slug, lang);
            return (
              <li key={place.slug} className="rounded-2xl border border-line px-3 py-2">
                <a href={placePath(place.slug)} className="text-sm text-fg underline-offset-2 hover:underline">
                  {item?.name ?? place.name}
                </a>
                <p className="mt-1 text-base leading-relaxed text-muted">{item?.description ?? place.description}</p>
                <p className="mt-1 break-all font-mono text-xs text-muted">{absoluteUrl(placePath(place.slug))}</p>
              </li>
            );
          })}
        </ul>
      </Block>
      <Block title={ui(lang, "install")}>
        <InstallHint />
      </Block>
      {copy.legal.map((block) => (
        <Block key={block.title} title={block.title}>
          {block.paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
        </Block>
      ))}
      <section className="mt-4 rounded-3xl border border-line bg-elev p-4" id="faq">
        <h2 className="font-serif text-xl tracking-tight">{ui(lang, "faq")}</h2>
        <div className="mt-3 space-y-2">
          {copy.faq.map((item) => (
            <details key={item.q} className="rounded-2xl border border-line px-3 py-2">
              <summary className="cursor-pointer text-sm font-medium text-fg">{item.q}</summary>
              <p className="mt-2 text-base leading-relaxed text-muted">{item.a}</p>
            </details>
          ))}
        </div>
      </section>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd(copy.faq, "/about", lang)) }} />
    </>
  );
}

export function AboutSheet({ onClose }: { onClose: () => void }) {
  const lang = useLang();
  const copy = aboutCopy(lang);
  return (
    <Sheet title={ui(lang, "about")} onClose={onClose}>
      <ShareLink path="/about" title={copy.title} text={copy.description} />
      <AboutBody />
    </Sheet>
  );
}

const journalCopy = {
  ru: { title: "Что изменилось", lead: "Последние изменения из основного репозитория VVVion. Не все из них уже доступны на сайте.", original: "Названия коммитов показаны на языке оригинала.", source: "Все коммиты на GitHub", loading: "Загружаем изменения", stale: "Показана последняя сохранённая история.", error: "Не удалось загрузить изменения. Историю можно открыть на GitHub.", retry: "Повторить" },
  en: { title: "What changed", lead: "Recent commits from the main VVVion repository. Some changes may not yet be live.", original: "Commit titles are shown in their original language.", source: "All commits on GitHub", loading: "Loading changes", stale: "Showing the most recent saved history.", error: "Changes could not be loaded. You can open the history on GitHub.", retry: "Retry" },
  kk: { title: "Не өзгерді", lead: "VVVion негізгі репозиторийіндегі соңғы өзгерістер. Кейбірі сайтқа әлі шықпаған болуы мүмкін.", original: "Коммит атаулары түпнұсқа тілінде көрсетіледі.", source: "GitHub-тағы барлық коммиттер", loading: "Өзгерістер жүктелуде", stale: "Соңғы сақталған тарих көрсетілді.", error: "Өзгерістер жүктелмеді. Тарихты GitHub-та ашуға болады.", retry: "Қайталау" },
} as const;

function Journal({ lang }: { lang: Lang }) {
  const [active, setActive] = useState(false);
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<ReleaseFeed>();
  const s = journalCopy[lang];
  useEffect(() => {
    if (window.location.hash === "#journal" || typeof IntersectionObserver === "undefined") {
      setActive(true);
      return;
    }
    const section = document.getElementById("journal");
    if (!section) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        setActive(true);
        observer.disconnect();
      }
    }, { rootMargin: "100px" });
    observer.observe(section);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!active) return;
    markReleaseRead();
    let current = true;
    void fetchReleaseCommits().then(
      value => { if (current) setResult(value); },
      () => { if (current) setResult({ commits: [], status: "unavailable" }); },
    );
    return () => { current = false; };
  }, [active, retry]);

  const groups = new Map<string, ReleaseCommit[]>();
  for (const commit of result?.commits ?? []) {
    const day = commit.date.slice(0, 10);
    const group = groups.get(day);
    if (group) group.push(commit);
    else groups.set(day, [commit]);
  }
  const dates = new Intl.DateTimeFormat(lang, { dateStyle: "long", timeZone: "UTC" });
  return (
    <section className="mt-4 scroll-mt-4 rounded-3xl border border-line bg-elev p-4 sm:p-5" id="journal">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-serif text-2xl tracking-tight">{s.title}</h2>
        {result?.commits[0] ? <span className="rounded-full border border-line bg-bg px-2.5 py-1 font-mono text-xs text-muted">{result.commits[0].sha.slice(0, 7)}</span> : null}
      </div>
      <p className="mt-2 text-base leading-relaxed text-muted">{s.lead}</p>
      <a className="inline-flex min-h-11 items-center text-sm font-medium text-accent underline-offset-4 hover:underline" href={RELEASE_HISTORY_URL} target="_blank" rel="noopener noreferrer">{s.source} <span aria-hidden="true" className="ml-1">↗</span></a>
      {!result && active ? <PageLoader compact label={s.loading} /> : null}
      {result?.status === "unavailable" ? (
        <div className="rounded-xl border border-line bg-bg p-3">
          <p role="status" className="text-sm text-muted">{s.error}</p>
          <button type="button" className="press mt-2 min-h-11 rounded-xl bg-subtle px-3 text-sm" onClick={() => { setResult(undefined); setRetry(value => value + 1); }}>{s.retry}</button>
        </div>
      ) : null}
      {result?.status === "stale" ? <p role="status" className="text-xs text-muted">{s.stale}</p> : null}
      {groups.size ? <p className="text-xs text-muted">{s.original}</p> : null}
      {[...groups].map(([day, commits]) => (
        <div key={day} className="mt-4">
          <h3 className="mb-2 text-sm font-semibold text-fg"><time dateTime={day}>{dates.format(new Date(day + "T00:00:00Z"))}</time></h3>
          <ol className="overflow-hidden rounded-2xl border border-line bg-bg">
            {commits.map(commit => (
              <li key={commit.sha} className="border-b border-line last:border-b-0">
                <a className="grid min-h-11 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-3 py-2.5 hover:bg-subtle focus-visible:outline-2 focus-visible:outline-accent" href={releaseCommitUrl(commit.sha)} target="_blank" rel="noopener noreferrer">
                  <span className="break-words text-sm leading-relaxed text-fg" dir="auto">{commit.subject}</span>
                  <code className="font-mono text-xs text-muted">{commit.sha.slice(0, 7)}</code>
                </a>
              </li>
            ))}
          </ol>
        </div>
      ))}
    </section>
  );
}

function InstallHint() {
  const lang = useLang();
  const [prompt, setPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [ios, setIos] = useState(false);
  const [standalone, setStandalone] = useState(false);
  const [windows, setWindows] = useState(false);

  useEffect(() => {
    const nav = navigator as Navigator & { standalone?: boolean };
    setStandalone(window.matchMedia("(display-mode: standalone)").matches || nav.standalone === true);
    setIos(/iphone|ipad|ipod/i.test(navigator.userAgent));
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setPrompt(event as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);

  useEffect(() => {
    if (isDesktop() || isApp()) return;
    let dead = false;
    void fetch("/api/app/desktop/update/windows/x86_64/0.0.0", { method: "GET" })
      .then((res) => {
        if (!dead && res.status === 200) setWindows(true);
      })
      .catch(() => undefined);
    return () => {
      dead = true;
    };
  }, []);

  if (isDesktop()) {
    return <p>{fill(ui(lang, "desktopOpen"), { system: desktopSystem() === "linux" ? "Linux" : "Windows", version: window.VvvionDesktop?.version || "—" })}</p>;
  }

  if (standalone) {
    return <p>{ui(lang, "installed")}</p>;
  }

  return (
    <>
      <p>{ui(lang, "installLead")}</p>
      <p>{ui(lang, "installOffline")}</p>
      {prompt ? (
        <button
          type="button"
          className="press mt-2 h-10 rounded-xl bg-accent px-3 text-sm font-medium text-accent-fg"
          onClick={() => {
            void prompt.prompt();
            void prompt.userChoice.finally(() => setPrompt(null));
          }}
        >
          {ui(lang, "installButton")}
        </button>
      ) : ios ? (
        <p>
          {ui(lang, "installIos")}{" "}
          <a href="/?install=1&platform=ios" className="text-fg underline-offset-2 hover:underline">
            {ui(lang, "installLook")}
          </a>
          .
        </p>
      ) : (
        <p>{ui(lang, "installBrowser")}</p>
      )}
      {windows && !isApp() ? (
        <a className="press mt-3 inline-flex h-11 items-center rounded-2xl bg-accent px-4 text-sm font-medium text-accent-fg" href="/app/desktop/latest" download>
          {ui(lang, "windowsDownload")}
        </a>
      ) : null}
    </>
  );
}

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-4 rounded-3xl border border-line bg-elev p-4">
      <h2 className="font-serif text-xl tracking-tight">{title}</h2>
      <div className="mt-2 space-y-2 text-base leading-relaxed text-muted">{children}</div>
    </section>
  );
}

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const lang = useLang();
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/45">
      <button type="button" className="absolute inset-0" aria-label={ui(lang, "close")} onClick={onClose} />
      <div className="relative flex h-full w-full max-w-md flex-col overflow-y-auto border-l border-line bg-bg">
        <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-line bg-bg/90 px-4 py-3 backdrop-blur">
          <div className="flex min-w-0 items-center gap-1">
            <BackButton onClick={onClose} label={ui(lang, "close")} />
            <h2 className="truncate font-serif text-2xl tracking-tight">{title}</h2>
          </div>
          <button type="button" className="press hidden h-10 rounded-xl px-3 text-sm text-muted md:inline-flex" onClick={onClose}>
            {ui(lang, "close")}
          </button>
        </div>
        <div className="px-4 pt-4 pb-10">{children}</div>
      </div>
    </div>
  );
}
