import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Share2 } from "lucide-react";
import { toast } from "sonner";
import { Mark } from "@/components/yaronetic/mark";
import { shareOut } from "@/lib/app-bridge";
import { useTx } from "@/lib/lang";
import "./bars.css";
import "./shared-top.css";

/** The top of every page that opens by a link: the same islands as in the product itself. */
export function SharedTop({ title, note, children }: { title: string; note?: ReactNode; children?: ReactNode }) {
  const tx = useTx();
  return (
    <header className="st-top isles">
      <Link to="/" className="press isle st-mark" aria-label="VVVion"><Mark size={30} /></Link>
      <div className="isle isle--title isle--chat"><p title={title}>{title}</p>{note ? <small>{note}</small> : null}</div>
      {children}
      <button type="button" className="press isle" aria-label={tx({ ru: "Поделиться ссылкой", en: "Share the link", kk: "Сілтемемен бөлісу" })}
        onClick={() => void shareOut({ url: window.location.href.split("#")[0], title }).then((how) => { if (how === "copy") toast(tx({ ru: "Ссылка скопирована", en: "Link copied", kk: "Сілтеме көшірілді" })); }, () => undefined)}>
        <Share2 aria-hidden />
      </button>
      <Link to="/" className="press isle isle--text st-own">{tx({ ru: "Открыть VVVion", en: "Open VVVion", kk: "VVVion ашу" })}</Link>
    </header>
  );
}

export function SharedGone({ text }: { text: string }) {
  const tx = useTx();
  return (
    <div className="st-page">
      <SharedTop title="VVVion" />
      <main className="st-gone">
        <h1>{tx({ ru: "Ссылка не действует", en: "This link does not work", kk: "Сілтеме жұмыс істемейді" })}</h1>
        <p>{text}</p>
        <Link to="/" className="press isle isle--text">{tx({ ru: "На главную", en: "To the start page", kk: "Басты бетке" })}</Link>
      </main>
    </div>
  );
}
