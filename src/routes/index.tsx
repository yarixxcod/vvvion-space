import { createFileRoute } from "@tanstack/react-router";
import { adminTab, type AdminTabId } from "@/lib/admin-tab";
import { App } from "@/components/yaronetic/app";
import { Landing } from "@/components/yaronetic/landing";
import { LANDING } from "@/components/yaronetic/landing-text";
import { getLandingFacts, NO_FACTS } from "@/lib/landing-facts";
import { storyLinkId } from "@/lib/app-nav";
import { documentHeadLang, normalizeLang, placeCopy, type Lang } from "@/lib/i18n";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { appOpened, isNewcomer } from "@/lib/home-view";
import { useLang } from "@/lib/lang";
import { isCircleTab, placePath, type CircleTab } from "@/lib/places";
import { appsJsonLd, faqJsonLd, seoHead, websiteJsonLd } from "@/lib/seo";
import { serviceView, type ServiceView } from "@/lib/service-view";
import { listModels } from "@/lib/social/admin";

function cleanId(value: unknown) {
  if (typeof value !== "string") return undefined;
  const id = value.trim();
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(id)) return undefined;
  return id;
}

const SHOP_SECTIONS = new Set(["main", "subs", "ai", "storage", "look", "gifts", "food"]);

function topupId(value: unknown) {
  if (typeof value !== "string") return undefined;
  const id = value.trim();
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ? id : undefined;
}

export const Route = createFileRoute("/")({
  validateSearch: (search: Record<string, unknown>): { place?: CircleTab; lang?: Lang; chat?: string; room?: string; story?: string; new?: boolean; topup?: string; s?: string; book?: string; view?: "read" | "watch" | "listen" | "play" | "mega"; artist?: string; svc?: ServiceView; event?: string; desktop?: "account"; adminTab?: AdminTabId; app?: boolean } => {
    const lang = normalizeLang(search.lang);
    const chat = cleanId(search.chat);
    const story = search.place === "chat" ? storyLinkId(search.story) : undefined;
    const room = story ? undefined : cleanId(search.room);
    const fresh = search.new === 1 || search.new === "1" || search.new === true || search.new === "true";
    const topup = topupId(search.topup);
    const section = typeof search.s === "string" && SHOP_SECTIONS.has(search.s) ? search.s : undefined;
    const event = cleanId(search.event);
    const svc = serviceView(search.svc);
    const admin = search.place === "admin" ? adminTab(search.adminTab) : undefined;
    return {
      place: isCircleTab(search.place) ? search.place : undefined,
      ...(lang ? { lang } : {}),
      ...(chat ? { chat } : {}),
      ...(room ? { room } : {}),
      ...(story ? { story } : {}),
      ...(fresh ? { new: true } : {}),
      ...(search.app === 1 || search.app === "1" || search.app === true || search.app === "true" ? { app: true } : {}),
      ...(topup ? { topup } : {}),
      ...(section ? { s: section } : {}),
      ...(cleanId(search.book) ? { book: cleanId(search.book) } : {}),
      ...(search.view === "read" || search.view === "watch" || search.view === "listen" || search.view === "play" || search.view === "mega" ? { view: search.view } : {}),
      ...(search.view === "listen" && typeof search.artist === "string" && search.artist.trim().length > 1 ? { artist: search.artist.slice(0, 120) } : {}),
      ...(svc ? { svc } : {}),
      ...(admin ? { adminTab: admin } : {}),
      ...(event ? { event } : {}),
      ...(search.desktop === "account" ? { desktop: "account" as const } : {}),
    };
  },
  loaderDeps: () => ({}),
  loader: async () => {
    const [models, newcomer] = await Promise.all([listModels().catch(() => []), isNewcomer().catch(() => false)]);
    const facts = newcomer ? await getLandingFacts().catch(() => NO_FACTS) : NO_FACTS;
    return { models, newcomer, facts };
  },
  head: ({ match, matches }) => {
    const lang = documentHeadLang(match.search.lang, matches);
    const place = match.search.place;
    if (place === "admin" || place === "profile" || match.search.story) {
      return { meta: [{ title: "vvvion.space" }, { name: "robots", content: "noindex, nofollow" }] };
    }
    if (place) {
      const slug = place === "chat" ? "messages" : place;
      const copy = placeCopy(slug, lang);
      if (copy) return seoHead(lang, placePath(slug), copy.title, copy.description);
    }
    const seo = LANDING[lang];
    return seoHead(lang, "/", seo.title, seo.description);
  },
  component: Home,
});

function Home() {
  const { models, newcomer, facts } = Route.useLoaderData();
  const search = Route.useSearch();
  const { place, chat, room, new: startNew, svc, event, desktop } = search;
  const { user } = useCurrentUserState();
  const lang = useLang();
  const seo = LANDING[lang];
  // Every address with something in it (a chat, a section, an order) opens the app. Only the bare "/" is about the service.
  const bare = Object.keys(search).every((key) => key === "lang" || search[key as keyof typeof search] === undefined);
  if (newcomer && bare && !user && !appOpened()) {
    return (
      <>
        <Landing facts={facts} models={[...new Set(models.map((model) => model.displayName))].slice(0, 6)} />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify([websiteJsonLd(seo.description), faqJsonLd(seo.faq, "/", lang)]) }} />
      </>
    );
  }
  const graph = place === "apps" ? appsJsonLd(lang) : websiteJsonLd(seo.description);
  return (
    <>
      <App initialModels={models} place={place} openChat={chat} openRoom={room} startNew={startNew} svc={svc} eventId={event} desktopAccount={desktop === "account"} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(graph) }} />
    </>
  );
}
