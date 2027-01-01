import { createFileRoute, redirect } from "@tanstack/react-router";
import { LegalDocument } from "@/components/yaronetic/legal-document";
import { PublicPage } from "@/components/yaronetic/public-page";
import { listPublicLegal } from "@/lib/legal/documents";

export const Route = createFileRoute("/legal")({
  loader: async () => {
    const documents = await listPublicLegal();
    // Nothing is published yet: the same rules in short are on the page about the service.
    if (!documents) throw redirect({ to: "/about", search: {} });
    return documents;
  },
  head: () => ({ meta: [{ title: "Документы VVVion Space" }] }),
  component: LegalPage,
});

function LegalPage() {
  const documents = Route.useLoaderData();
  return (
    <PublicPage title="Документы VVVion Space" path="/legal" description="Политика конфиденциальности и правила использования">
      <nav className="mb-4 flex flex-wrap gap-4 text-sm text-accent">
        <a href="#privacy" className="underline">Политика конфиденциальности</a>
        <a href="#terms" className="underline">Правила использования</a>
      </nav>
      <div id="privacy"><LegalDocument html={documents.privacyHtml} date={documents.publishedAt} /></div>
      <div id="terms" className="mt-8 border-t border-line pt-5"><LegalDocument html={documents.termsHtml} date={documents.publishedAt} /></div>
    </PublicPage>
  );
}
