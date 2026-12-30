import { createFileRoute } from "@tanstack/react-router";
import { mobileGet } from "@/lib/mobile/http.server";
import { mobileConfig } from "@/lib/mobile/catalog.server";
import { aboutCopy, LANGS } from "@/lib/i18n";

/** "?about=ru" adds what the site tells about itself: the app shows it on a screen of its own. */
const read = ({ request }: { request: Request }) =>
  mobileGet(request, "public", () => {
    const lang = LANGS.find((code) => code === new URL(request.url).searchParams.get("about"));
    if (!lang) return mobileConfig;
    const { lead, blocks, faq, legal } = aboutCopy(lang);
    return { ...mobileConfig, about: { lead, blocks, faq, legal } };
  }, { cache: "public, max-age=60" });

export const Route = createFileRoute("/api/mobile/v1/config")({
  server: { handlers: { GET: read, HEAD: read } },
});
