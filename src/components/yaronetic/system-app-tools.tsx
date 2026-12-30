import { useEffect, useState } from "react";
import { Copy, Headphones, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { appCheckUpdates, appCopy, appHas, desktopHas, desktopSystem, isApp, isDesktop } from "@/lib/app-bridge";
import { txNow, useLang, useTx } from "@/lib/lang";
import { browserOf } from "@/lib/support-facts";

/** What the support asks for first. No names, no addresses, no messages. */
function collect(lang: string): [string, string][] {
  const root = document.documentElement;
  let app = txNow({ ru: "сайт", en: "website", kk: "сайт" });
  let web = browserOf(navigator.userAgent);
  if (isDesktop()) app = `${desktopSystem() === "linux" ? "Linux" : "Windows"} ${window.VvvionDesktop?.version || ""}`.trim();
  else if (isApp()) {
    try {
      const info = window.VvvionApp?.info?.();
      app = `Android ${info?.version || ""}${info?.versionCode ? ` (${info.versionCode})` : ""}`;
      if (info?.webView) web = `WebView ${info.webView}`;
    } catch {
      /* the shell has gone */
    }
  }
  return [
    ["VVVion", app],
    [txNow({ ru: "Браузер", en: "Browser", kk: "Браузер" }), web],
    [txNow({ ru: "Экран", en: "Screen", kk: "Экран" }), `${window.innerWidth}×${window.innerHeight}, ×${Math.round(window.devicePixelRatio * 100) / 100}`],
    [txNow({ ru: "Язык и тема", en: "Language and theme", kk: "Тіл мен тақырып" }), `${lang}, ${root.classList.contains("light") ? "light" : "dark"}, ${root.dataset.paper || "plain"}`],
    [txNow({ ru: "Сеть", en: "Network", kk: "Желі" }), navigator.onLine ? txNow({ ru: "есть", en: "online", kk: "бар" }) : txNow({ ru: "нет", en: "offline", kk: "жоқ" })],
    [txNow({ ru: "Страница", en: "Page", kk: "Бет" }), window.location.pathname],
  ];
}

/** "О приложении": the version and the data that goes along with a question to the support. */
export function AppAbout({ onSupport }: { /** Null for a guest: there is nobody to answer to. */ onSupport: ((facts: string) => void) | null }) {
  const tx = useTx();
  const lang = useLang();
  const [facts, setFacts] = useState<[string, string][]>([]);
  const [updates, setUpdates] = useState(false);
  useEffect(() => {
    setFacts(collect(lang));
    setUpdates(isDesktop() ? desktopHas("checkUpdates") : isApp() && appHas("checkUpdates"));
  }, [lang]);
  const text = facts.map(([name, value]) => `${name}: ${value}`).join("\n");
  const button = "press inline-flex min-h-11 flex-1 basis-52 items-center justify-center gap-2 rounded-2xl border border-line px-3 text-sm font-medium";
  return (
    <section className="vv-account-settings-group p-4">
      <h3 className="text-sm font-semibold">{tx({ ru: "О приложении", en: "About the app", kk: "Қолданба туралы" })}</h3>
      <p className="mt-1 text-[13px] leading-snug text-muted">{tx({ ru: "Если что-то не работает, пришлите эти данные вместе с вопросом. Паролей и переписки в них нет.", en: "If something does not work, send this data with your question. It holds no passwords or messages.", kk: "Бірдеңе істемесе, осы деректерді сұрақпен бірге жіберіңіз. Онда құпиясөз бен хат-хабар жоқ." })}</p>
      <dl className="mt-3 space-y-1.5 text-[13px]">
        {facts.map(([name, value]) => <div key={name} className="flex justify-between gap-4"><dt className="shrink-0 text-muted">{name}</dt><dd className="min-w-0 break-words text-end">{value}</dd></div>)}
      </dl>
      <div className="mt-3 flex flex-wrap gap-2">
        {onSupport ? <button type="button" className={button} onClick={() => onSupport(text)}><Headphones className="size-4" aria-hidden />{tx({ ru: "Отправить в поддержку", en: "Send to support", kk: "Қолдауға жіберу" })}</button> : null}
        <button type="button" className={button} onClick={() => void appCopy(text).then((ok) => { if (ok) toast(tx({ ru: "Данные скопированы", en: "Data copied", kk: "Деректер көшірілді" })); })}><Copy className="size-4" aria-hidden />{tx({ ru: "Скопировать", en: "Copy", kk: "Көшіру" })}</button>
        {updates ? <button type="button" className={button} onClick={() => appCheckUpdates()}><RefreshCw className="size-4" aria-hidden />{tx({ ru: "Проверить обновления", en: "Check for updates", kk: "Жаңартуды тексеру" })}</button> : null}
      </div>
    </section>
  );
}
