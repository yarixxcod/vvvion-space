import { Link } from "@tanstack/react-router";
import { Clapperboard, FolderKanban, HardDrive, MessagesSquare } from "lucide-react";
import { useLang } from "@/lib/lang";
import { cn } from "@/lib/utils";
import { useNativeBars } from "@/lib/native-bars";
import "./bars.css";
import "./workspace-dock.css";

const TABS = [
  { id: "chat", to: "/", icon: MessagesSquare, label: { ru: "Чат", en: "Chat", kk: "Чат" } },
  { id: "projects", to: "/projects", icon: FolderKanban, label: { ru: "Проекты", en: "Projects", kk: "Жобалар" } },
  { id: "studio", to: "/studio", icon: Clapperboard, label: { ru: "Video Studio", en: "Video Studio", kk: "Video Studio" } },
  { id: "disk", to: "/disk", icon: HardDrive, label: { ru: "Хранилище", en: "Storage", kk: "Қойма" } },
] as const;
export type WorkspaceTab = (typeof TABS)[number]["id"];

const NAV = { ru: "Рабочие разделы", en: "Workspaces", kk: "Жұмыс бөлімдері" };

export function WorkspaceDock({ active, inside, className }: { active: WorkspaceTab; /** A screen inside the section, such as Forge in Projects: a tap on the section leads back to it. */ inside?: string; className?: string }) {
  const lang = useLang();
  useNativeBars({ tabs: "work", tab: active, title: inside || (active === "chat" ? "VVVion" : TABS.find((item) => item.id === active)!.label[lang]), head: false, back: "", unread: 0 });
  return (
    <nav data-site-bar className={cn("wd bar-isle", className)} aria-label={NAV[lang]}>
      {TABS.map(({ id, to, icon: Icon, label }) => (
        // The language is the only search parameter every workspace shares, so one typed route stands for all.
        <Link key={id} to={to as "/"} search={lang === "ru" ? {} : { lang }} className="press wd-tab" title={label[lang]}
          activeOptions={{ exact: true }} aria-current={id === active ? "page" : undefined}
          onClick={(event) => { if (id === active && !inside) event.preventDefault(); }}>
          <Icon aria-hidden="true" />
          <span>{label[lang]}</span>
        </Link>
      ))}
    </nav>
  );
}
