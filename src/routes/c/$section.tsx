import { lazy, Suspense, useEffect, useState } from "react";
import { Link, createFileRoute, notFound } from "@tanstack/react-router";
import { PageLoader } from "@/components/yaronetic/page-loader";
import { PlaceRail } from "@/components/yaronetic/main-menu";
import { PublicPage, ShareLink } from "@/components/yaronetic/public-page";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { documentHeadLang, normalizeLang, placeCopy, ui, type Lang } from "@/lib/i18n";
import { useLang } from "@/lib/lang";
import { PLACES, placeBySlug, placePath } from "@/lib/places";
import { serviceView, type ServiceView } from "@/lib/service-view";
import { appsJsonLd, seoHead } from "@/lib/seo";

const Circle = lazy(() => import("@/components/yaronetic/circle").then((mod) => ({ default: mod.Circle })));

export const Route = createFileRoute("/c/$section")({
  validateSearch: (search: Record<string, unknown>): { lang?: Lang; svc?: ServiceView; event?: string } => {
    const lang = normalizeLang(search.lang);
    const event = typeof search.event === "string" && /^[A-Za-z0-9_-]{8,80}$/.test(search.event.trim()) ? search.event.trim() : undefined;
    const svc = serviceView(search.svc);
    return {
      ...(lang ? { lang } : {}),
      ...(svc ? { svc } : {}),
      ...(event ? { event } : {}),
    };
  },
  loader: ({ params }) => {
    const place = placeBySlug(params.section);
    if (!place) throw notFound();
    return place;
  },
  head: ({ loaderData, match, matches }) => {
    const lang = documentHeadLang(match.search.lang, matches);
    const copy = loaderData ? placeCopy(loaderData.slug, lang) : undefined;
    if (!loaderData || !copy) {
      return { meta: [{ title: "vvvion.space" }] };
    }
    return seoHead(lang, placePath(loaderData.slug), copy.title, copy.description);
  },
  component: SectionPage,
});

function SectionPage() {
  const place = Route.useLoaderData();
  const { user, isPending } = useCurrentUserState();
  const { svc, event } = Route.useSearch();
  const [ready, setReady] = useState(false);
  const lang = useLang();
  const copy = placeCopy(place.slug, lang) ?? {
    name: place.name,
    title: place.title,
    description: place.description,
    lead: place.lead,
  };
  useEffect(() => setReady(true), []);
  if (place.slug === "apps" || (ready && !isPending && user)) {
    return (
      <div className="flex h-dvh">
        {user ? <PlaceRail place={place.tab} /> : null}
        <div className="flex min-w-0 flex-1 flex-col">
          <Suspense fallback={<PageLoader fill />}>
            <Circle tab={place.tab} svc={svc} eventId={event} />
          </Suspense>
        </div>
      </div>
    );
  }
  return (
    <PublicPage
      title={copy.name}
      path={placePath(place.slug)}
      description={copy.description}
      crumbs={[
        { name: "vvvion.space", path: "/" },
        { name: ui(lang, "circle"), path: "/about" },
        { name: copy.name, path: placePath(place.slug) },
      ]}
    >
      <p className="mb-4 text-sm leading-relaxed text-fg">{copy.lead}</p>
      {place.slug === "apps" ? <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(appsJsonLd(lang)) }} /> : null}
      <div className="mb-8 flex flex-wrap items-center gap-x-4 gap-y-2">
        <Link to="/login" search={{ lang, redirect: placePath(place.slug) }} className="press inline-flex min-h-12 items-center rounded-2xl bg-accent px-5 text-sm font-medium text-accent-fg">{ui(lang, "signUpGift")}</Link>
        <Link to="/login" search={{ lang, redirect: placePath(place.slug), mode: "in" }} className="inline-flex min-h-11 items-center text-sm text-muted underline underline-offset-4">{ui(lang, "haveAccountSignIn")}</Link>
        <ShareLink path={placePath(place.slug)} title={copy.title} text={copy.description} />
      </div>
      <nav aria-label={ui(lang, "otherSections")}>
        <h2 className="mb-3 font-serif text-2xl">{ui(lang, "otherSections")}</h2>
        <ul className="grid gap-2 sm:grid-cols-2">
          {PLACES.filter((item) => item.slug !== place.slug).map((item) => {
            const itemCopy = placeCopy(item.slug, lang);
            return (
              <li key={item.slug}>
                <Link to="/c/$section" params={{ section: item.slug }} search={{ lang }} className="press block rounded-2xl border border-line bg-elev px-4 py-3 hover:border-line-strong">
                  <span className="block text-sm font-medium text-fg">{itemCopy?.name ?? item.name}</span>
                  <span className="mt-0.5 block text-sm leading-snug text-muted">{itemCopy?.lead ?? item.lead}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </PublicPage>
  );
}
