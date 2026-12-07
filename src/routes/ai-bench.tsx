import { createFileRoute } from "@tanstack/react-router";
import { BenchService } from "@/components/yaronetic/bench-service";
import { PublicPage } from "@/components/yaronetic/public-page";
import { documentHeadLang, normalizeLang, type Lang } from "@/lib/i18n";
import { useLang } from "@/lib/lang";
import { seoHead } from "@/lib/seo";

const copy = {
  ru: "Открытый каталог моделей VVVion: результаты тестов, контекст и сравнение без регистрации.",
  en: "Explore VVVion models, benchmark results and context windows. Compare without signing in.",
  kk: "VVVion үлгілерінің ашық каталогы: сынақ нәтижелері, контекст көлемі және тіркелусіз салыстыру.",
} satisfies Record<Lang, string>;

export const Route = createFileRoute("/ai-bench")({
  validateSearch: (search: Record<string, unknown>) => {
    const lang = normalizeLang(search.lang);
    return lang ? { lang } : {};
  },
  head: ({ match, matches }) => {
    const lang = documentHeadLang(match.search.lang, matches);
    return seoHead(lang, "/ai-bench", "AI Bench · VVVion", copy[lang]);
  },
  component: AiBenchPage,
});

function AiBenchPage() {
  const lang = useLang();
  return (
    <PublicPage title="AI Bench" path="/ai-bench" description={copy[lang]} wide>
      <BenchService />
    </PublicPage>
  );
}
