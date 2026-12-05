import { createContext, useCallback, useContext, useEffect, type ReactNode } from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { LANGS, normalizeLang, resolveUiLang, ui, type Lang } from "@/lib/i18n";
import type { RegionPreference } from "@/lib/document-preferences";
import { cn } from "@/lib/utils";
import { MAIN_ORIGIN } from "@/lib/site-hosts";

const STORAGE_KEY = "vvvion.lang";

let clientLang: Lang = "ru";

export function readUiLang(): Lang {
  return clientLang;
}

function readStored(): Lang | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    return normalizeLang(localStorage.getItem(STORAGE_KEY));
  } catch {
    return undefined;
  }
}

function writeStored(lang: Lang) {
  try {
    localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    /* storage can be blocked in a private preview */
  }
  document.cookie = `vvvion_lang=${lang}; Path=/; Max-Age=31536000; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
}

const Ctx = createContext<{
  lang: Lang;
  setLang: (lang: Lang) => void;
  regional: boolean;
  regionPreference: RegionPreference;
  isMirrorHost: boolean;
}>({
  regional: false,
  regionPreference: "auto",
  isMirrorHost: false,
  lang: "ru",
  setLang: () => {},
});

export function LangProvider({ children, defaultLang, savedLang, regional, regionPreference, isMirrorHost }: {
  children: ReactNode;
  defaultLang: Lang;
  savedLang?: Lang;
  regional: boolean;
  regionPreference: RegionPreference;
  isMirrorHost: boolean;
}) {
  const urlLang = useRouterState({ select: (state) => normalizeLang(state.location.search.lang) });
  const lang = resolveUiLang(urlLang, savedLang, defaultLang);
  const navigate = useNavigate();

  if (typeof window !== "undefined") clientLang = lang;

  const setLang = useCallback(
    (next: Lang) => {
      writeStored(next);
      void navigate({
        to: ".",
        search: (prev) => ({ ...prev, lang: next }),
        hash: true,
        replace: true,
        resetScroll: false,
      });
    },
    [navigate],
  );

  useEffect(() => {
    if (urlLang) {
      writeStored(urlLang);
      return;
    }
    if (!savedLang) {
      // Upgrade preferences from a pre-cookie client via the same router transition
      // as the language picker, so route titles and metadata update with the UI.
      const stored = readStored();
      if (stored) setLang(stored);
    }
  }, [urlLang, savedLang, setLang]);

  return <Ctx.Provider value={{ lang, setLang, regional, regionPreference, isMirrorHost }}>{children}</Ctx.Provider>;
}

export function useRegionChoice(): RegionPreference {
  return useContext(Ctx).regionPreference;
}

export function useIsMirrorHost(): boolean {
  return useContext(Ctx).isMirrorHost;
}

export function useLang(): Lang {
  return useContext(Ctx).lang;
}

export function useSetLang(): (lang: Lang) => void {
  return useContext(Ctx).setLang;
}

export function useTx() {
  const lang = useLang();
  return useCallback((copy: Record<Lang, string>) => copy[lang] ?? copy.ru, [lang]);
}

export function txNow(copy: Record<Lang, string>): string {
  return copy[readUiLang()] ?? copy.ru;
}

const NAMES: Record<Lang, string> = { ru: "Русский", en: "English", kk: "Қазақша" };

export function LangSwitch({ compact = false }: { compact?: boolean }) {
  const { lang, setLang, regional } = useContext(Ctx);
  const label = ui(lang, "language");
  const disclosure = compact ? (
    <details className="relative">
      <summary className="press flex min-h-11 min-w-11 list-none items-center justify-center rounded-xl border border-line bg-elev px-2 text-xs font-semibold text-muted hover:bg-subtle [&::-webkit-details-marker]:hidden" aria-label={`${label}: ${NAMES[lang]}`}>
        {lang.toUpperCase()}
      </summary>
      <div className="absolute end-0 top-full z-[1] mt-1 flex min-w-max gap-1 rounded-2xl border border-line bg-elev p-1 shadow-[var(--shadow)]" role="group" aria-label={label}>
        {LANGS.map((code) => <button
          key={code}
          type="button"
          lang={code}
          aria-pressed={lang === code}
          aria-label={NAMES[code]}
          className={cn("press min-h-11 min-w-11 rounded-xl px-2 text-xs font-semibold", lang === code ? "bg-accent text-accent-fg" : "text-muted hover:bg-subtle")}
          onClick={(event) => {
            const details = event.currentTarget.closest("details");
            if (details) {
              details.open = false;
              details.querySelector("summary")?.focus();
            }
            setLang(code);
          }}
        >{code.toUpperCase()}</button>)}
      </div>
    </details>
  ) : null;
  if (disclosure) return disclosure;

  return (
    <div className="w-full px-1 py-1">
      <div role="group" aria-label={label}>
        <p className="px-1 pb-1 text-sm font-medium">{label}</p>
        <div className="grid grid-cols-3 gap-1">
          {LANGS.map((code) => <button
            key={code}
            type="button"
            lang={code}
            aria-pressed={lang === code}
            className={cn("press min-h-11 min-w-0 rounded-xl border px-1 text-xs font-medium", lang === code ? "border-accent bg-accent text-accent-fg" : "border-line bg-elev text-muted hover:bg-subtle")}
            onClick={() => setLang(code)}
          >{NAMES[code]}</button>)}
        </div>
      </div>
      {regional && <RegionLinks lang={lang} />}
    </div>
  );
}

function RegionLinks({ lang }: { lang: Lang }) {
  const selected = useRegionChoice();
  const isMirror = useIsMirrorHost();
  const copy = {
    ru: {
      title: "Регион сайта", main: "Основной сайт", mirror: "Зеркало", auto: "Автовыбор",
      hint: "При автовыборе сайт определяет страну по вашему IP-адресу.",
      current: "Сейчас открыт:",
    },
    en: {
      title: "Site region", main: "Main site", mirror: "Regional mirror", auto: "Automatic",
      hint: "Automatic uses your IP address to determine your country.",
      current: "Currently open:",
    },
    kk: {
      title: "Сайт аймағы", main: "Негізгі сайт", mirror: "Аймақтық айна", auto: "Автоматты",
      hint: "Автоматты таңдау еліңізді IP мекенжайыңыз бойынша анықтайды.",
      current: "Қазір ашық:",
    },
  }[lang];
  return (
    <div className="mt-4">
      <nav aria-label={copy.title}>
        <h3 className="mb-2 text-sm font-medium text-fg">{copy.title}</h3>
        <ul className="flex flex-wrap gap-1.5">
          {(["main", "mirror", "auto"] as const).map((choice) => (
            <li key={choice} className="flex flex-1">
              <a
                href={`${choice === "mirror" ? "" : MAIN_ORIGIN}/?region=${choice}`}
                aria-current={selected === choice ? "true" : undefined}
                className={cn(
                  "press flex min-h-11 flex-1 items-center justify-center rounded-xl border px-2 text-center text-xs font-medium",
                  selected === choice ? "border-accent bg-accent text-accent-fg" : "border-line text-muted",
                )}
              >
                {copy[choice]}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <p className="mt-2 text-xs leading-relaxed text-muted">
        <span>{copy.current} {isMirror ? copy.mirror : copy.main}. </span>
        {copy.hint} <a className="underline" href="https://db-ip.com" rel="noreferrer">IP Geolocation by DB-IP</a>
      </p>
    </div>
  );
}
