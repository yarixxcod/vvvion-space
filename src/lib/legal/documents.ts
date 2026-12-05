import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { assertAdmin } from "@/lib/social/access";

export type { LegalCopy } from "./documents.server";

export const listPublicLegal = createServerFn({ method: "GET" }).handler(async () => {
  const { readLegalCopy } = await import("./documents.server");
  return readLegalCopy();
});

export const loadLegalDraft = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    await assertAdmin(context.userId);
    const { readLegalCopy } = await import("./documents.server");
    const [draft, published] = await Promise.all([readLegalCopy(true), readLegalCopy()]);
    return { draft, published };
  });

function legalDraftInput(raw: unknown) {
  const data = raw as { privacyHtml?: unknown; termsHtml?: unknown; publish?: unknown } | null;
  if (!data || typeof data.privacyHtml !== "string" || typeof data.termsHtml !== "string" ||
    data.privacyHtml.length > 60_000 || data.termsHtml.length > 60_000) {
    throw new Error("Документы должны быть не длиннее 60 000 символов каждый.");
  }
  return { privacyHtml: data.privacyHtml, termsHtml: data.termsHtml, publish: data.publish === true };
}

export const previewLegalDraft = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(legalDraftInput)
  .handler(async ({ context, data }) => {
    await assertAdmin(context.userId);
    const { cleanLegalHtml } = await import("./documents.server");
    return { privacyHtml: cleanLegalHtml(data.privacyHtml), termsHtml: cleanLegalHtml(data.termsHtml) };
  });

export const updateLegalDraft = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(legalDraftInput)
  .handler(async ({ context, data }) => {
    await assertAdmin(context.userId);
    const { saveLegalCopy } = await import("./documents.server");
    return saveLegalCopy(data);
  });
