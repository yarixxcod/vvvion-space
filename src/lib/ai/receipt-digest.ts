/** What the search has brought, told without a model: the person gets the findings even when no model could write the answer. */
export function receiptDigest(receipts: { tool: string; result: string }[]): string {
  const found = new Map<string, { title: string; excerpt: string }>();
  for (const { result } of receipts) {
    let data: unknown;
    try { data = JSON.parse(result); } catch { data = cutSources(result); }
    const rows = Array.isArray(data) ? data : data && typeof data === "object" && Array.isArray((data as { sources?: unknown }).sources) ? (data as { sources: unknown[] }).sources : [];
    for (const row of rows) {
      if (!row || typeof row !== "object") continue;
      const { title, url, excerpt, snippet } = row as Record<string, unknown>;
      const text = typeof excerpt === "string" ? excerpt : typeof snippet === "string" ? snippet : "";
      if (typeof url !== "string" || !/^https?:\/\/[^\s<>()]+$/.test(url) || typeof title !== "string" || !title.trim() || found.has(url)) continue;
      found.set(url, { title: title.trim(), excerpt: text.replace(/\s+/g, " ").trim().slice(0, 260) });
    }
  }
  if (!found.size) return "";
  const plain = (value: string) => value.replace(/[\\`*_[\]<>|~]/g, "\\$&");
  return ["Модель не дописала ответ, поэтому показываю, что нашлось. Это отрывки страниц, без моих выводов:",
    ...[...found].slice(0, 6).map(([url, item]) => `- [${plain(item.title.slice(0, 140))}](${url})${item.excerpt ? `: ${plain(item.excerpt)}` : ""}`),
    "Можно нажать «Повторить» или выбрать другую модель."].join("\n");
}

/** A receipt cut in the middle still holds whole sources before the cut. */
function cutSources(text: string): unknown[] {
  const rows: unknown[] = [];
  for (const match of text.matchAll(/\{[^{}]*"url"\s*:[^{}]*\}/g)) try { rows.push(JSON.parse(match[0])); } catch { /* a broken piece */ }
  return rows;
}
