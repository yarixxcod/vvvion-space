import type { collectResearchReport } from "./research-report.ts";

export type PublicResearchReport = Awaited<ReturnType<typeof collectResearchReport>>;
export type ResearchLanguage = "ru" | "en" | "kk";
type CacheEntry = { until: number; report: PublicResearchReport };

export function makeResearchCache(now: () => number = Date.now) {
  const entries = new Map<string, CacheEntry>();
  const key = (actor: string, chatId: string, engine: string, query: string) =>
    JSON.stringify([actor, chatId, engine, query.normalize("NFKC").toLowerCase().replace(/\s+/gu, " ").trim()]);
  return {
    get(actor: string | null, chatId: string | undefined, engine: string, query: string) {
      if (!actor || !chatId) return;
      const id = key(actor, chatId, engine, query), hit = entries.get(id);
      if (!hit) return;
      if (hit.until <= now()) { entries.delete(id); return; }
      return { ...hit.report, summary: hit.report.summary ? { ...hit.report.summary, cached: true } : undefined };
    },
    set(actor: string | null, chatId: string | undefined, engine: string, query: string, report: PublicResearchReport) {
      if (!actor || !chatId || report.evidence.length < 2) return;
      if (entries.size >= 64) entries.delete(entries.keys().next().value!);
      entries.set(key(actor, chatId, engine, query), { until: now() + 180_000, report });
    },
  };
}

function cell(raw: string, limit: number) {
  return raw.replace(/\s+/gu, " ").trim().slice(0, limit).replace(/[\\\x60*_[\]<>|~!&]/gu, "\\$&");
}
function sourceLink(raw: string) {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password ||
        [...url.searchParams.keys()].some(name => /(?:^|[_-])(?:token|secret|password|auth|api[_-]?key|signature)(?:$|[_-])/iu.test(name))) return null;
    return url.href.replace(/[|<>\\]/g, character => encodeURIComponent(character));
  } catch { return null; }
}

export function formatPublicResearch(report: PublicResearchReport, language: ResearchLanguage) {
  const labels = {
    ru: ["Проверенные варианты", "Источник", "Что подтверждает страница", "Перечень по доступным источникам, не рейтинг."],
    en: ["Verified options", "Source", "What the page confirms", "A list from the available sources, not a ranking."],
    kk: ["Тексерілген нұсқалар", "Дереккөз", "Бет нені растайды", "Қолжетімді дереккөздер тізімі, рейтинг емес."],
  }[language];
  const rows = report.evidence.flatMap(({ source, excerpts }) => {
    const href = sourceLink(source.url), proof = excerpts[0]?.trim();
    if (!href || !proof) return [];
    const label = cell(source.title || new URL(href).hostname, 122);
    return [`| [${label}](<${href}>) | ${cell(proof, 250)} |`];
  });
  if (!rows.length) return "";
  return [`## ${labels[0]}`, "", `| ${labels[1]} | ${labels[2]} |`, "| --- | --- |", ...rows, "", labels[3]].join("\n");
}
