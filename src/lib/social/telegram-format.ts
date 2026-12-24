/** Markdown of the models → the small HTML subset of Telegram. Pure; everything unknown stays plain text. */
export const escapeHtml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function inline(raw: string, site: string): string {
  const kept: string[] = [];
  const keep = (html: string) => `\u0001${kept.push(html) - 1}\u0002`;
  let text = raw.replace(/`([^`\n]+)`/g, (_all, code: string) => keep(`<code>${escapeHtml(code)}</code>`));
  text = text.replace(/!?\[([^\]\n]{0,300})\]\((https?:\/\/[^\s)]+|\/[^\s)]*)\)/g, (all, label: string, url: string) => {
    if (all.startsWith("!")) return "";
    return keep(`<a href="${escapeHtml(url.startsWith("/") ? site + url : url).replace(/"/g, "&quot;")}">${escapeHtml(label.replace(/\\([[\]\\*_`])/g, "$1").replace(/\*\*|__/g, "") || url)}</a>`);
  });
  text = escapeHtml(text)
    .replace(/\*\*([^\n]+?)\*\*/g, "<b>$1</b>")
    .replace(/__([^\n_]+?)__/g, "<b>$1</b>")
    .replace(/~~([^\n]+?)~~/g, "<s>$1</s>")
    .replace(/(^|[^\p{L}\p{N}*])\*([^\s*][^\n*]*?)\*(?=$|[^\p{L}\p{N}*])/gu, "$1<i>$2</i>")
    .replace(/(^|[^\p{L}\p{N}_/])_([^\s_][^\n_]*?)_(?=$|[^\p{L}\p{N}_])/gu, "$1<i>$2</i>")
    .replace(/\\([\\*_`[\]()#~])/g, "$1");
  // eslint-disable-next-line no-control-regex -- our own placeholders
  return text.replace(/\u0001(\d+)\u0002/g, (_all, index: string) => kept[Number(index)] ?? "");
}

const cells = (line: string) => line.trim().replace(/^\||\|$/g, "").split("|").map((cell) => cell.trim());

/** A table does not fit a phone: every row becomes a small list under its first cell. */
function table(rows: string[], site: string): string {
  const [head, ...body] = rows.filter((row) => !/^\s*\|?[\s:|-]+\|?\s*$/.test(row)).map(cells);
  if (!head) return "";
  if (!body.length) return inline(head.join(" · "), site);
  return body.map((row) => [`<b>${inline(row[0] ?? "", site)}</b>`, ...row.slice(1).flatMap((cell, index) => cell ? [`${head[index + 1] ? `${inline(head[index + 1]!, site)}: ` : ""}${inline(cell, site)}`] : [])].join("\n")).join("\n\n");
}

export function telegramHtml(markdown: string, site = "https://vvvion.space"): string {
  // eslint-disable-next-line no-control-regex -- control bytes are not text, and two of them mark our placeholders
  const lines = markdown.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").split("\n");
  const out: string[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    const fence = /^\s*(`{3,}|~{3,})\s*([\w+#.-]*)\s*$/.exec(line);
    if (fence) {
      const code: string[] = [];
      while (++i < lines.length && !lines[i]!.trim().startsWith(fence[1]!)) code.push(lines[i]!);
      const lang = fence[2] ? ` class="language-${fence[2].replace(/[^\w+#.-]/g, "")}"` : "";
      out.push(`<pre><code${lang}>${escapeHtml(code.join("\n"))}</code></pre>`);
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(line) && /^\s*\|?[\s:|-]+\|?\s*$/.test(lines[i + 1] ?? "")) {
      const rows = [line];
      while (/^\s*\|.*\|?\s*$/.test(lines[i + 1] ?? "") && (lines[i + 1] ?? "").includes("|")) rows.push(lines[++i]!);
      out.push(table(rows, site));
      continue;
    }
    const heading = /^\s{0,3}#{1,6}\s+(.+?)\s*#*$/.exec(line);
    if (heading) { out.push(`<b>${inline(heading[1]!.replace(/\*\*/g, ""), site)}</b>`); continue; }
    if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) { out.push(""); continue; }
    const quote = /^\s*>\s?(.*)$/.exec(line);
    if (quote) {
      const rows = [quote[1]!];
      while (/^\s*>/.test(lines[i + 1] ?? "")) rows.push(lines[++i]!.replace(/^\s*>\s?/, ""));
      out.push(`<blockquote>${rows.map((row) => inline(row, site)).join("\n")}</blockquote>`);
      continue;
    }
    const item = /^(\s*)[-*+]\s+(.*)$/.exec(line);
    out.push(item ? `${"  ".repeat(Math.min(3, Math.floor(item[1]!.length / 2)))}• ${inline(item[2]!.replace(/^\[[ xX]\]\s*/, (mark) => /x/i.test(mark) ? "✓ " : "☐ "), site)}` : inline(line, site));
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** Splits long Markdown on paragraphs and keeps every code block closed in its own part. */
export function splitMarkdown(text: string, limit = 3_300): string[] {
  const parts: string[] = [];
  let current = "";
  let fence = "";
  const push = () => {
    if (!current.trim()) { current = ""; return; }
    parts.push((fence ? `${current}\n\`\`\`` : current).trim());
    current = fence ? `${fence}\n` : "";
  };
  for (const raw of text.slice(0, 28_000).split("\n")) {
    let line = raw;
    while (line.length > limit) {
      if (current.trim()) push();
      let end = line.lastIndexOf(" ", limit);
      if (end < limit / 2) end = limit;
      if (/[\uD800-\uDBFF]/.test(line[end - 1]!)) end -= 1;
      current += line.slice(0, end);
      push();
      line = line.slice(end).trimStart();
    }
    if (current.length + line.length + 1 > limit) push();
    current += `${current && !current.endsWith("\n") ? "\n" : ""}${line}`;
    if (!line) current += "\n";
    const mark = /^\s*```([\w+#.-]*)/.exec(line);
    if (mark) fence = fence ? "" : `\`\`\`${mark[1]}`;
  }
  fence = "";
  push();
  return parts;
}

/** Pictures of the answer that live on the person's own Disk. */
export function diskImages(markdown: string): string[] {
  return [...new Set([...markdown.matchAll(/!\[[^\]]*\]\((?:https:\/\/vvvion\.space)?\/api\/disk\/([A-Za-z0-9_-]{8,80})\)/g)].map((match) => match[1]!))].slice(0, 4);
}
