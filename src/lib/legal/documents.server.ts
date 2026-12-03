import sanitizeHtml from "sanitize-html";
import { getSql, withTransaction, type Sql } from "@/lib/db";
import { privacyDraft, termsDraft } from "./defaults.server";

export type LegalCopy = { id: string; privacyHtml: string; termsHtml: string; publishedAt: string | null };

export function cleanLegalHtml(value: string) {
  return sanitizeHtml(value, {
    allowedTags: ["h2", "h3", "h4", "p", "ul", "ol", "li", "strong", "em", "a", "br", "blockquote", "table", "thead", "tbody", "tr", "th", "td"],
    allowedAttributes: { a: ["href", "title"] },
    allowedSchemes: ["https", "mailto"],
    allowProtocolRelative: false,
    nestingLimit: 12,
  }).trim();
}

export async function readLegalCopy(draft = false, sql?: Sql): Promise<LegalCopy | null> {
  const db = sql ?? await getSql();
  const rows = await db<LegalCopy>`
    select id, privacy_html as "privacyHtml", terms_html as "termsHtml", published_at::text as "publishedAt"
    from legal_versions where (published_at is null) = ${draft}
    order by published_at desc, id desc limit 1
  `;
  const row = rows[0];
  if (row) return { ...row, privacyHtml: cleanLegalHtml(row.privacyHtml), termsHtml: cleanLegalHtml(row.termsHtml) };
  if (!draft) return null;
  return { id: "", privacyHtml: privacyDraft.trim(), termsHtml: termsDraft.trim(), publishedAt: null };
}

export async function saveLegalCopy(input: { privacyHtml: string; termsHtml: string; publish: boolean }) {
  const privacy = cleanLegalHtml(input.privacyHtml);
  const terms = cleanLegalHtml(input.termsHtml);
  if (!privacy.replace(/<[^>]*>/g, "").trim() || !terms.replace(/<[^>]*>/g, "").trim()) {
    throw new Error("Заполните оба документа.");
  }
  if (input.publish && /\[[^\]]+\]/.test(privacy + terms)) {
    throw new Error("Заполните поля в квадратных скобках перед публикацией.");
  }
  return withTransaction(async (sql) => {
    await sql`lock table legal_versions in share row exclusive mode`;
    const id = crypto.randomUUID();
    await sql`delete from legal_versions where published_at is null`;
    if (input.publish) {
      await sql`insert into legal_versions (id, privacy_html, terms_html, published_at) values (${id}, ${privacy}, ${terms}, now())`;
    }
    await sql`insert into legal_versions (id, privacy_html, terms_html) values (${input.publish ? crypto.randomUUID() : id}, ${privacy}, ${terms})`;
    return readLegalCopy(false, sql);
  });
}
