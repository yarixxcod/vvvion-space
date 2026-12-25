import { createFileRoute, notFound } from "@tanstack/react-router";
import { TopicPage } from "@/components/yaronetic/landing";
import { TOPIC_LABELS, TOPIC_TEXT, isTopic } from "@/components/yaronetic/landing-topics";
import { documentHeadLang, normalizeLang, type Lang } from "@/lib/i18n";
import { getLandingFacts } from "@/lib/landing-facts";
import { useLang } from "@/lib/lang";
import { faqJsonLd, localizedUrl, seoHead } from "@/lib/seo";

export const Route = createFileRoute("/ai/$topic")({
  validateSearch: (search: Record<string, unknown>): { lang?: Lang } => {
    const lang = normalizeLang(search.lang);
    return lang ? { lang } : {};
  },
  loader: async ({ params }) => {
    if (!isTopic(params.topic)) throw notFound();
    return { topic: params.topic, bot: params.topic === "telegram" ? await getLandingFacts().then((facts) => facts.bot).catch(() => "") : "" };
  },
  head: ({ match, matches, params }) => {
    if (!isTopic(params.topic)) return { meta: [{ title: "vvvion.space" }, { name: "robots", content: "noindex" }] };
    const lang = documentHeadLang(match.search.lang, matches);
    const page = TOPIC_TEXT[lang][params.topic];
    return seoHead(lang, `/ai/${params.topic}`, page.title, page.description);
  },
  component: AiTopic,
});

function AiTopic() {
  const { topic, bot } = Route.useLoaderData();
  const lang = useLang();
  const page = TOPIC_TEXT[lang][topic];
  const path = `/ai/${topic}`;
  const crumbs = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: TOPIC_LABELS[lang].home, item: localizedUrl("/", lang) },
      { "@type": "ListItem", position: 2, name: page.name, item: localizedUrl(path, lang) },
    ],
  };
  return (
    <>
      <TopicPage key={topic} topic={topic} bot={bot} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify([crumbs, faqJsonLd(page.faq, path, lang)]) }} />
    </>
  );
}
