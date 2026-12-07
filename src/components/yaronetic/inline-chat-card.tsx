import { createElement, useMemo } from "react";
import { useTx } from "@/lib/lang";
import { parseChatCard, type ChatCardNode } from "@/lib/ai/chat-cards";
import "./inline-chat-card.css";

function renderNode(node: ChatCardNode, index: number): React.ReactNode {
  if (typeof node === "string") return node;
  const props = { key: index, className: node.presets.length ? node.presets.map(name => `vv-card-${name}`).join(" ") : undefined };
  const rendered = createElement(node.tag, props, node.children.map(renderNode));
  // The containing card stays within the message at mobile widths; only a
  // wide table scrolls, with the table's native reading order left intact.
  return node.tag === "table" ? <div key={index} className="vv-card-table-scroll">{rendered}</div> : rendered;
}

export default function InlineChatCard({ html, closed, overflow, live }: {
  html: string;
  closed: boolean;
  overflow: boolean;
  live: boolean;
}) {
  const tx = useTx();
  const nodes = useMemo(() => closed && !overflow ? parseChatCard(html) : null, [closed, overflow, html]);
  if (!nodes) return (
    <div className="vv-inline-card vv-inline-card-status">
      {!closed && live && !overflow
        ? tx({ ru: "Готовлю карточку…", en: "Preparing the visual…", kk: "Көрнекі блок дайындалып жатыр…" })
        : tx({ ru: "Карточка недоступна", en: "Inline visual unavailable", kk: "Көрнекі блок қолжетімсіз" })}
    </div>
  );
  return <div data-vvvion-inline-card="" className="vv-inline-card">{nodes.map(renderNode)}</div>;
}
