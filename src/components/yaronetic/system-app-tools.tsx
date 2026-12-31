import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { appCheckUpdates, appHas, desktopHas, isApp, isDesktop } from "@/lib/app-bridge";
import { useTx } from "@/lib/lang";

/** Only for the programs that can look for a new version of themselves. */
export function AppUpdates() {
  const tx = useTx();
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(isDesktop() ? desktopHas("checkUpdates") : isApp() && appHas("checkUpdates")), []);
  if (!ready) return null;
  return <button type="button" className="press vv-account-settings-group flex min-h-13 w-full items-center gap-3 px-4 text-left text-sm font-medium" onClick={() => appCheckUpdates()}>
    <RefreshCw className="size-[18px] text-accent" aria-hidden />{tx({ ru: "Проверить обновления", en: "Check for updates", kk: "Жаңартуларды тексеру" })}
  </button>;
}
