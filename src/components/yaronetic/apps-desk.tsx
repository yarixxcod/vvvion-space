import { useEffect, useState, type ReactNode } from "react";
import { AppWindow, Bot, Download, Monitor, Sparkles, Terminal } from "lucide-react";
import { toast } from "sonner";
import { desktopSystem, isApp } from "@/lib/app-bridge";
import { ui, type Lang } from "@/lib/i18n";
import { useLang, useTx } from "@/lib/lang";
import { absoluteUrl } from "@/lib/places";
import { isSiteHost } from "@/lib/site-hosts";
import "./apps-desk.css";

type DesktopRelease = { version: string; href: string };
type AndroidRelease = { versionName: string; apkUrl: string };

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

/** The button stands in the head of the section, beside the search. */
export async function shareApps(lang: Lang) {
  const url = absoluteUrl("/?place=apps");
  try {
    if (typeof navigator.share === "function") {
      await navigator.share({ title: ui(lang, "apps"), text: ui(lang, "subApps"), url });
      return;
    }
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return;
  }
  try {
    await navigator.clipboard.writeText(url);
    toast(ui(lang, "copied"));
  } catch {
    toast(url);
  }
}

export function AppsDesk() {
  const lang = useLang();
  const tx = useTx();
  const [windows, setWindows] = useState<DesktopRelease | null>(null);
  const [linux, setLinux] = useState<DesktopRelease | null>(null);
  const [android, setAndroid] = useState<AndroidRelease | null>(null);
  const [prompt, setPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [ios, setIos] = useState(false);
  const [standalone, setStandalone] = useState(false);
  const here = desktopSystem();

  useEffect(() => {
    const nav = navigator as Navigator & { standalone?: boolean };
    setStandalone(window.matchMedia("(display-mode: standalone)").matches || nav.standalone === true || isApp());
    setIos(/iphone|ipad|ipod/i.test(navigator.userAgent));
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setPrompt(event as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);

  useEffect(() => {
    let dead = false;
    for (const [system, show, latest] of [["windows", setWindows, "/app/desktop/latest"], ["linux", setLinux, "/app/desktop/latest.deb"]] as const) {
      if (here === system) continue;
      void fetch(`/api/app/desktop/update/${system}/x86_64/0.0.0`)
        .then(async (res) => {
          if (dead || res.status !== 200) return;
          const body = (await res.json()) as { version?: string; url?: string };
          const href = typeof body.url === "string" ? safeDesktop(body.url) : null;
          if (body.version) show({ version: body.version, href: href || latest });
        })
        .catch(() => undefined);
    }
    void fetch("/app/version.json")
      .then(async (res) => {
        if (dead || !res.ok) return;
        const body = (await res.json()) as { versionName?: string; apkUrl?: string };
        if (body.versionName && body.apkUrl && safeApk(body.apkUrl)) {
          setAndroid({ versionName: body.versionName, apkUrl: safeApk(body.apkUrl) || "" });
        }
      })
      .catch(() => undefined);
    return () => {
      dead = true;
    };
  }, [here]);

  const own = typeof window === "undefined" ? undefined : window.VvvionDesktop?.version;
  const soon = tx({ ru: "Скоро появится", en: "Coming soon", kk: "Жақында шығады" });
  const inside = tx({ ru: "Вы уже в этой программе. О новой версии она скажет сама.", en: "You are already in this app. It tells you about a new version itself.", kk: "Сіз осы қолданбадасыз. Жаңа нұсқа туралы өзі айтады." });
  return (
    <div className="h-full overflow-y-auto">
      <div className="ad">
        <div className="ad-lead">
          <h2>{tx({ ru: "Скачайте VVVion", en: "Get VVVion", kk: "VVVion жүктеп алыңыз" })}</h2>
          <p>{tx({ ru: "Работает быстрее и с уведомлениями", en: "Faster, and with notifications", kk: "Жылдамырақ және хабарландырулары бар" })}</p>
        </div>
        <Card best icon={<Bot aria-hidden />} name="Android" version={android?.versionName} note={tx({ ru: "APK · Быстрая установка на телефон", en: "APK · Quick to install on a phone", kk: "APK · Телефонға тез орнатылады" })}>
          {android ? <a className="press ad-get ad-get--main" href={android.apkUrl} download><Download aria-hidden />{tx({ ru: "Установить приложение", en: "Install the app", kk: "Қолданбаны орнату" })}</a> : <p className="ad-note">{soon}</p>}
        </Card>
        <Card icon={<Monitor aria-hidden />} name="Windows" version={here === "windows" ? own : windows?.version} note={tx({ ru: "64-бит · Установщик .exe", en: "64-bit · .exe installer", kk: "64-бит · .exe орнатқышы" })}>
          {here === "windows" ? <p className="ad-note">{inside}</p> : windows ? <div className="ad-row"><a className="press ad-get" href={windows.href} download aria-label={ui(lang, "windowsDownload")}>{tx({ ru: "Скачать", en: "Download", kk: "Жүктеу" })}</a></div> : <p className="ad-note">{soon}</p>}
        </Card>
        <Card icon={<Terminal aria-hidden />} name="Linux" version={here === "linux" ? own : linux?.version} note={tx({ ru: "64-бит · Ubuntu, Debian, Fedora", en: "64-bit · Ubuntu, Debian, Fedora", kk: "64-бит · Ubuntu, Debian, Fedora" })}>
          {here === "linux" ? <p className="ad-note">{inside}</p> : linux ? <div className="ad-row">
            <a className="press ad-get" href={linux.href} download>{tx({ ru: "Скачать .deb", en: "Download .deb", kk: ".deb жүктеу" })}</a>
            <a className="press ad-get" href="/app/desktop/latest.rpm" download>{tx({ ru: "Скачать .rpm", en: "Download .rpm", kk: ".rpm жүктеу" })}</a>
          </div> : <p className="ad-note">{soon}</p>}
        </Card>
        <Card icon={<AppWindow aria-hidden />} name={tx({ ru: "Браузер", en: "Browser", kk: "Браузер" })} note={standalone
          ? tx({ ru: "Уже открыто отдельным окном", en: "Already open in its own window", kk: "Бөлек терезеде ашық" })
          : tx({ ru: "Отдельное окно без установки файла", en: "Its own window, no file to install", kk: "Файлсыз бөлек терезе" })}>
          {standalone ? null : prompt ? <div className="ad-row"><button type="button" className="press ad-get" onClick={() => { void prompt.prompt(); void prompt.userChoice.finally(() => setPrompt(null)); }}>{ui(lang, "installButton")}</button></div>
            : <p className="ad-note">{ios ? ui(lang, "installIos") : tx({ ru: "В меню браузера выберите «Установить приложение».", en: "Choose “Install app” in the browser menu.", kk: "Браузер мәзірінен «Қолданбаны орнату» таңдаңыз." })}</p>}
        </Card>
      </div>
    </div>
  );
}

function Card({ best = false, icon, name, version, note, children }: { best?: boolean; icon: ReactNode; name: string; version?: string; note: string; children?: ReactNode }) {
  const tx = useTx();
  return (
    <article className={best ? "ad-card ad-card--best" : "ad-card"}>
      {best ? <p className="ad-pill"><Sparkles aria-hidden />{tx({ ru: "Рекомендуется", en: "Recommended", kk: "Ұсынылады" })}</p> : null}
      <div className="ad-head">
        <span className="ad-mark">{icon}</span>
        <div className="min-w-0"><h3>{name}{version ? <small>v{version}</small> : null}</h3><p>{note}</p></div>
      </div>
      {children}
    </article>
  );
}

function safeDesktop(url: string): string | null {
  try {
    const parsed = new URL(url, "https://vvvion.space");
    if (parsed.protocol !== "https:" || !isSiteHost(parsed.hostname)) return null;
    if (!/^\/app\/desktop\/[\w.-]+\.(exe|deb|rpm)$/i.test(parsed.pathname)) return null;
    return parsed.pathname;
  } catch {
    return null;
  }
}

function safeApk(url: string): string | null {
  if (url.startsWith("/app/") && !url.includes("..") && !url.includes("\\")) return url;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" || !isSiteHost(parsed.hostname)) return null;
    if (!parsed.pathname.startsWith("/app/") || parsed.pathname.includes("..")) return null;
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return null;
  }
}
