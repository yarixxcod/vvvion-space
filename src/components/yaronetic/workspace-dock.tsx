import { Link } from "@tanstack/react-router";
import { Clapperboard, CodeXml, MessagesSquare, Shapes } from "lucide-react";
import { useLang } from "@/lib/lang";
import { cn } from "@/lib/utils";
import "./workspace-dock.css";

const TABS = [
  { id: "chat", to: "/", icon: MessagesSquare, label: { ru: "Чат", en: "Chat", kk: "Чат" } },
  { id: "forge", to: "/forge", icon: CodeXml, label: { ru: "Forge", en: "Forge", kk: "Forge" } },
  { id: "studio", to: "/studio", icon: Clapperboard, label: { ru: "Studio", en: "Studio", kk: "Studio" } },
  { id: "artifacts", to: "/artifacts", icon: Shapes, label: { ru: "Артефакты", en: "Artifacts", kk: "Артефактілер" } },
] as const;
export type WorkspaceTab = (typeof TABS)[number]["id"];

const NAV = { ru: "Рабочие разделы", en: "Workspaces", kk: "Жұмыс бөлімдері" };

export function WorkspaceDock({ active, className }: { active: WorkspaceTab; className?: string }) {
  const lang = useLang();
  return (
    <nav className={cn("wd", className)} aria-label={NAV[lang]}>
      {TABS.map(({ id, to, icon: Icon, label }) => (
        // The language is the only search parameter every workspace shares, so one typed route stands for all.
        <Link key={id} to={to as "/"} search={lang === "ru" ? {} : { lang }} className="press wd-tab" title={label[lang]}
          activeOptions={{ exact: true }} aria-current={id === active ? "page" : undefined}
          onClick={(event) => { if (id === active) event.preventDefault(); }}>
          <Icon aria-hidden="true" />
          <span>{label[lang]}</span>
        </Link>
      ))}
    </nav>
  );
}
