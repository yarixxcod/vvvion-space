import { useId, useState, useSyncExternalStore } from "react";
import { Link } from "@tanstack/react-router";
import type { Lang } from "@/lib/i18n";
import { useLang } from "@/lib/lang";
import { METRICA_CONSENT_KEY, metricaFrameUrl, metricaPage } from "@/lib/yandex-metrica";

const consentEvent = "vvvion:analytics-consent";

function getConsent(): string | null {
  try {
    return localStorage.getItem(METRICA_CONSENT_KEY);
  } catch {
    return "deny";
  }
}

function subscribe(callback: () => void) {
  const handleStorage = (event: StorageEvent) => {
    if (event.key === METRICA_CONSENT_KEY || event.key === null) callback();
  };
  window.addEventListener("storage", handleStorage);
  window.addEventListener(consentEvent, callback);
  return () => {
    window.removeEventListener("storage", handleStorage);
    window.removeEventListener(consentEvent, callback);
  };
}

function setConsent(value: "allow" | "deny") {
  try {
    localStorage.setItem(METRICA_CONSENT_KEY, value);
  } catch {
    // A browser without usable storage stays opted out.
  }
  window.dispatchEvent(new Event(consentEvent));
}

const copy = {
  ru: {
    title: "Настройки аналитики", privacy: "Политика конфиденциальности",
    description: "Разрешить Яндекс Метрике считать просмотры открытых страниц? Чат и личные разделы не отслеживаются. Отказ не ограничивает доступ к сайту.",
    allow: "Разрешить аналитику", deny: "Не разрешать", on: "Аналитика включена", off: "Аналитика выключена",
  },
  en: {
    title: "Analytics settings", privacy: "Privacy policy",
    description: "Allow Yandex Metrica to count visits to public pages? Chat and private pages are not tracked. You can use the site without analytics.",
    allow: "Allow analytics", deny: "Do not allow", on: "Analytics is on", off: "Analytics is off",
  },
  kk: {
    title: "Талдау баптаулары", privacy: "Құпиялылық саясаты",
    description: "Яндекс Метрикаға ашық беттердің қаралымдарын санауға рұқсат бересіз бе? Чат пен жеке бөлімдер бақыланбайды. Бас тарту сайтқа кіруді шектемейді.",
    allow: "Талдауға рұқсат беру", deny: "Рұқсат бермеу", on: "Талдау қосулы", off: "Талдау өшірулі",
  },
} satisfies Record<Lang, Record<string, string>>;

const serverSnapshot = () => "pending";
const button = "press min-h-11 rounded-xl border border-line px-3 text-sm hover:bg-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

export function PublicPageMetrica({ path }: { path: string }) {
  const lang = useLang();
  const [open, setOpen] = useState(false);
  const controls = useId();
  const choice = useSyncExternalStore(subscribe, getConsent, serverSnapshot);
  if (choice === "pending" || !metricaPage(path) ||
      document.documentElement.dataset.yandexMetrica !== "true") return null;
  const text = copy[lang];
  const frame = metricaFrameUrl(location.origin, path, choice);
  const isLegal = path === "/legal";
  const showSettings = isLegal || choice === null || open;
  const decide = (value: "allow" | "deny") => {
    setOpen(true);
    setConsent(value);
  };
  return <>
    {frame && <iframe key={frame} src={frame} title={text.title} aria-hidden="true" tabIndex={-1}
      sandbox="allow-scripts" referrerPolicy="no-referrer" hidden />}
    <aside className="mt-8 rounded-2xl border border-line bg-elev px-4 py-3" aria-label={text.title}>
      {(isLegal || choice === null)
        ? <h2 className="font-medium" id={isLegal ? "analytics" : undefined}>{text.title}</h2>
        : <button type="button" aria-expanded={showSettings} aria-controls={controls}
            className="press min-h-11 text-sm text-accent underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            onClick={() => setOpen((previous) => !previous)}>{text.title}</button>}
      <div id={controls} hidden={!showSettings}>
        <p className="mt-1 text-sm text-muted">{text.description}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className={button} aria-pressed={choice === "allow"} onClick={() => decide("allow")}>
            {text.allow}
          </button>
          <button type="button" className={button} aria-pressed={choice === "deny"} onClick={() => decide("deny")}>
            {text.deny}
          </button>
        </div>
        {choice !== null && <p className="mt-2 text-sm text-muted" role="status">{choice === "allow" ? text.on : text.off}</p>}
        {!isLegal && <Link to="/legal" hash="privacy" className="inline-flex min-h-11 items-center text-sm text-accent underline">
          {text.privacy}
        </Link>}
      </div>
    </aside>
  </>;
}
