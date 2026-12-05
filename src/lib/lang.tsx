import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { LANGS, explicitLangFromSearch, ui, type Lang } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { MAIN_ORIGIN } from "@/lib/site-hosts";

import ruFlag from "flag-icons/flags/4x3/ru.svg";
import enFlag from "flag-icons/flags/4x3/gb.svg";
import kkFlag from "flag-icons/flags/4x3/kz.svg";

const STORAGE_KEY = "vvvion.lang";

let clientLang: Lang = "ru";

export function readUiLang(): Lang {
  return clientLang;
}

function readStored(): Lang | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? explicitLangFromSearch(`lang=${raw}`) : undefined;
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

const Ctx = createContext<{ lang: Lang; setLang: (lang: Lang) => void; regional: boolean }>({
  regional: false,
  lang: "ru",
  setLang: () => {},
});

export function LangProvider({ children, defaultLang, savedLang, regional }: {
  children: ReactNode;
  defaultLang: Lang;
  savedLang?: Lang;
  regional: boolean;
}) {
  const searchStr = useRouterState({ select: (state) => state.location.searchStr });
  const urlLang = explicitLangFromSearch(searchStr);
  const [pick, setPick] = useState<Lang | null>(null);
  const lang = pick ?? urlLang ?? savedLang ?? defaultLang;
  const navigate = useNavigate();

  if (typeof window !== "undefined") clientLang = lang;

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => {
    if (urlLang) {
      writeStored(urlLang);
      setPick(null);
      return;
    }
    if (!savedLang) {
      const stored = readStored();
      if (stored) {
        writeStored(stored);
        setPick(stored);
      }
    }
  }, [urlLang, savedLang]);

  const setLang = useCallback(
    (next: Lang) => {
      writeStored(next);
      setPick(next);
      document.documentElement.lang = next;
      const url = new URL(window.location.href);
      url.searchParams.set("lang", next);
      window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
      void navigate({
        to: ".",
        search: (prev) => {
          const copy: Record<string, unknown> = { ...((prev as Record<string, unknown> | undefined) ?? {}) };
          copy.lang = next;
          return copy;
        },
        replace: true,
        resetScroll: false,
      });
    },
    [navigate],
  );

  return <Ctx.Provider value={{ lang, setLang, regional }}>{children}</Ctx.Provider>;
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

const FLAGS: Record<Lang, string> = { ru: ruFlag, en: enFlag, kk: kkFlag };

function Flag({ code }: { code: Lang }) {
  return <img src={FLAGS[code]} alt="" width={24} height={18}
    className="h-[18px] w-6 shrink-0 rounded-[4px] object-cover ring-1 ring-black/15 dark:ring-white/15" draggable={false} />;
}

export function LangSwitch({ compact = false }: { compact?: boolean }) {
  const { lang, setLang, regional } = useContext(Ctx);
  const label = ui(lang, "language");
  return (
    <div className={cn(compact ? "inline-flex" : "block w-full px-1 py-1")} role="group" aria-label={label}>
      {compact ? null : <p className="px-1 pb-1 text-xs text-faint">{label}</p>}
      <div className={cn("grid grid-cols-3 gap-1", compact ? "" : "w-full")}>
        {LANGS.map((code) => {
          const on = lang === code;
          return (
            <button
              key={code}
              type="button"
              aria-pressed={on}
              aria-label={NAMES[code]}
              title={NAMES[code]}
              className={cn(
                "press inline-flex items-center justify-center gap-1.5 border text-xs",
                compact ? "h-10 rounded-xl px-1.5" : "h-11 min-w-0 rounded-xl px-2",
                on ? "border-accent bg-accent font-medium text-accent-fg" : "border-line bg-elev text-muted",
              )}
              onClick={() => setLang(code)}
            >
              <Flag code={code} />
              {compact ? null : <span className="truncate">{NAMES[code]}</span>}
            </button>
          );
        })}
      </div>
      {!compact && regional && <RegionLinks lang={lang} />}
    </div>
  );
}

function RegionLinks({ lang }: { lang: Lang }) {
  const copy = {
    ru: ["Регион сайта", "Основной сайт", "Зеркало", "Автовыбор"],
    en: ["Site region", "Main site", "Regional mirror", "Automatic"],
    kk: ["Сайт аймағы", "Негізгі сайт", "Аймақтық айна", "Автоматты таңдау"],
  }[lang];
  return (
    <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 px-1 text-xs text-faint" role="group" aria-label={copy[0]}>
      <a className="underline" href={MAIN_ORIGIN + "/?region=main"}>{copy[1]}</a>
      <a className="underline" href="/?region=mirror">{copy[2]}</a>
      <a className="underline" href={MAIN_ORIGIN + "/?region=auto"}>{copy[3]}</a>
      <a className="underline" href="https://db-ip.com" rel="noreferrer">IP Geolocation by DB-IP</a>
    </div>
  );
}
