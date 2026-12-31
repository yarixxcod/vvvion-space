import { Link } from "@tanstack/react-router";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { useLang, useTx } from "@/lib/lang";
import { Disk } from "./disk";
import { PageLoader } from "./page-loader";
import { SectionBoundary } from "./section-unavailable";
import { WorkBack, WorkMenu } from "./main-menu";
import "./artifacts.css";

/** Files of the person beside the chat: the Disk and the Megadisk. The same screen opens in Circle. */
export function StoragePage() {
  const tx = useTx();
  const lang = useLang();
  const { user, isPending } = useCurrentUserState();
  const inside = Boolean(user && !user.isDevFallback);
  return (
    <div className="wp st-page">
      <main className="wp-main st-main">
        <header><WorkBack /><h1 className="isle isle--title"><span>{tx({ ru: "Хранилище", en: "Storage", kk: "Қойма" })}</span></h1></header>
        {isPending ? <PageLoader /> : inside ? <div className="st-body"><SectionBoundary><Disk /></SectionBoundary></div> : (
          <div className="wp-empty">
            <strong>{tx({ ru: "Файлы, которые всегда под рукой", en: "Files always at hand", kk: "Әрқашан қол астындағы файлдар" })}</strong>
            <p>{tx({ ru: "Войдите, чтобы открыть Диск и Мегадиск.", en: "Sign in to open the Disk and the Megadisk.", kk: "Диск пен Мегадискіні ашу үшін кіріңіз." })}</p>
            <Link className="press wp-button wp-primary" to="/login" search={{ lang, redirect: "/disk" }}>{tx({ ru: "Войти", en: "Sign in", kk: "Кіру" })}</Link>
          </div>
        )}
      </main>
      <div className="wd-page"><WorkMenu section="disk" /></div>
    </div>
  );
}
