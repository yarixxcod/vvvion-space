import { Spinner } from "./spinner";
import { ChevronRight, CodeXml, FileCheck2, FileText, Globe, Shapes } from "lucide-react";
import { artifactTitle, type ArtifactKind } from "@/lib/artifacts";
import { useTx } from "@/lib/lang";

const ICONS = { html: Globe, svg: Shapes, document: FileText, code: CodeXml, file: FileCheck2 };

export function ArtifactIcon({ kind }: { kind: ArtifactKind }) {
  const Icon = ICONS[kind];
  return <Icon aria-hidden="true" />;
}

export function useKindLabel() {
  const tx = useTx();
  return (kind: ArtifactKind) => kind === "html" ? tx({ ru: "Страница", en: "Web page", kk: "Бет" })
    : kind === "svg" ? tx({ ru: "Графика", en: "Graphic", kk: "Графика" })
    : kind === "document" ? tx({ ru: "Документ", en: "Document", kk: "Құжат" })
    : kind === "file" ? tx({ ru: "Файл", en: "File", kk: "Файл" })
    : tx({ ru: "Код", en: "Code", kk: "Код" });
}

/** Stands in the reply for a long page, drawing or document. */
export function ArtifactCard({ kind, code, live, onOpen }: { kind: ArtifactKind; code: string; live?: boolean; onOpen: () => void }) {
  const tx = useTx();
  const label = useKindLabel();
  const lines = code.split("\n").length;
  return (
    <button type="button" className="press ac-card" disabled={live} onClick={onOpen}>
      <span className="ac-icon">{live ? <Spinner /> : <ArtifactIcon kind={kind} />}</span>
      <span className="ac-text">
        <strong>{artifactTitle(kind, code) || label(kind)}</strong>
        <span>{live
          ? `${tx({ ru: "Создаю", en: "Creating", kk: "Жасалуда" })} · ${tx({ ru: "строк", en: "lines", kk: "жол" })}: ${lines}`
          : `${label(kind)} · ${tx({ ru: "открыть", en: "open", kk: "ашу" })}`}</span>
      </span>
      {live ? null : <ChevronRight aria-hidden="true" className="ac-chevron" />}
    </button>
  );
}
