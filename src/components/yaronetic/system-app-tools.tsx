import { useEffect, useState } from "react";
import { toast } from "sonner";
import { appCheckUpdates, appHas, appOpenSettings, appCopy, desktopHas, desktopSystem, isApp, isDesktop } from "@/lib/app-bridge";
import { useTx } from "@/lib/lang";

export function AppAbout() {
  const tx = useTx();
  const [info, setInfo] = useState<{ version?: string; versionCode?: number; webView?: string; webViewMajor?: number } | null>(null);
  useEffect(() => {
    if (!isApp()) return;
    try {
      const next = window.VvvionApp?.info?.();
      if (next && typeof next === "object") setInfo(next);
    } catch {
      /* the shell has gone */
    }
  }, []);
  if (isDesktop()) {
    const version = window.VvvionDesktop?.version || "—";
    return (
      <div className="vv-account-settings-group p-3 sm:p-4">
        <p className="text-sm">{tx({ ru: "О приложении", en: "About the app", kk: "Қолданба туралы" })}</p>
        <p className="mt-1 text-sm text-muted">{version}</p>
        <p className="mt-0.5 text-[13px] text-faint">{desktopSystem() === "linux" ? "Linux" : "Windows"}</p>
        {desktopHas("checkUpdates") ? (
          <button type="button" className="press mt-3 min-h-11 rounded-xl border border-line px-3 text-sm" onClick={() => appCheckUpdates()}>
            {tx({ ru: "Проверить обновления", en: "Check for updates", kk: "Жаңартуды тексеру" })}
          </button>
        ) : null}
      </div>
    );
  }
  if (!isApp()) return null;
  const version = info?.version || "—";
  const code = info?.versionCode ? ` · ${info.versionCode}` : "";
  const web = info?.webView ? `WebView ${info.webView}${info.webViewMajor ? ` (${info.webViewMajor})` : ""}` : "";
  return (
    <div className="vv-account-settings-group p-3 sm:p-4">
      <p className="text-sm">{tx({ ru: "О приложении", en: "About the app", kk: "Қолданба туралы" })}</p>
      <p className="mt-1 text-sm text-muted">
        {version}
        {code}
      </p>
      {web ? <p className="mt-0.5 text-[13px] text-faint">{web}</p> : null}
      <button
        type="button"
        className="press mt-3 h-11 rounded-2xl border border-line px-3 text-sm"
        onClick={() => {
          let payload: unknown = info;
          try {
            payload = window.VvvionApp?.debugLog?.() ?? info;
          } catch {
            payload = info;
          }
          const text = JSON.stringify(payload ?? {}, null, 2);
          void appCopy(text).then((ok) => {
            if (ok) toast(tx({ ru: "Лог скопирован", en: "Log copied", kk: "Журнал көшірілді" }));
          });
        }}
      >
        {tx({ ru: "Скопировать лог", en: "Copy log", kk: "Журналды көшіру" })}
      </button>
    </div>
  );
}

export function AppTools() {
  const tx = useTx();
  const [settings, setSettings] = useState(false);
  const [updates, setUpdates] = useState(false);
  useEffect(() => {
    if (!isApp()) return;
    setSettings(appHas("appSettings"));
    setUpdates(appHas("checkUpdates"));
  }, []);
  if (!settings && !updates) return null;
  return (
    <div className="vv-account-settings-group p-3 sm:p-4">
      <p className="text-sm">{tx({ ru: "Приложение", en: "App", kk: "Қолданба" })}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {settings ? (
          <button type="button" className="press min-h-10 rounded-xl border border-line px-3 text-sm" onClick={() => appOpenSettings()}>
            {tx({ ru: "Настройки приложения", en: "App settings", kk: "Қолданба баптауы" })}
          </button>
        ) : null}
        {updates ? (
          <button type="button" className="press min-h-10 rounded-xl border border-line px-3 text-sm" onClick={() => appCheckUpdates()}>
            {tx({ ru: "Проверить обновления", en: "Check for updates", kk: "Жаңартуды тексеру" })}
          </button>
        ) : null}
      </div>
    </div>
  );
}
