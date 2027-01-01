import { createRootRoute, HeadContent, Outlet, retainSearchParams, Scripts } from "@tanstack/react-router";
import { AuthProvider } from "@/lib/auth/provider";
import { PreviewHostBridge } from "@/components/preview-host-bridge";
import { PickSheet } from "@/components/yaronetic/pick-sheet";
import { Pwa } from "@/components/yaronetic/pwa";
import { AppBridgeHost } from "@/components/yaronetic/app-bridge-host";
import { AlarmHost } from "@/components/yaronetic/alarm-host";
import { CallLayer } from "@/components/yaronetic/call-layer";
import { PhotoEditorHost } from "@/components/yaronetic/photo-editor-host";
import { AccountPanelHost } from "@/components/yaronetic/account-menu";
import { PetHost } from "@/components/yaronetic/pet-host";
import { PersonCardHost } from "@/components/yaronetic/person-card";
import { ToastStack } from "@/components/yaronetic/toast-stack";
import { MusicDockHost } from "@/components/yaronetic/music-dock-host";
import { PullRefresh } from "@/components/yaronetic/pull-refresh";
import { NotFoundPage } from "@/lib/error-component";
import { documentHeadLang, LANGS, normalizeLang, type Lang } from "@/lib/i18n";
import { LangProvider, useLang } from "@/lib/lang";
import { documentPreferences, type RegionPreference } from "@/lib/document-preferences";
import { PAPER_BG } from "@/lib/ai/paper";
import { localeOf } from "@/lib/seo";
import { MAIN_ORIGIN, MIRROR_HOST, MIRROR_ORIGIN } from "@/lib/site-hosts";
import { DESKTOP_UA_SOURCE } from "@/lib/desktop-shell";
import "../styles.css";

const apiHostBoot = `try{if(location.hostname==="api.vvvion.space"&&location.pathname!=="/v1"&&location.pathname.indexOf("/v1/")!==0)location.replace("/v1/models")}catch(e){}`;
const mirrorCanonical = `try{if(location.hostname===${JSON.stringify(MIRROR_HOST)}){var main=${JSON.stringify(MAIN_ORIGIN)};document.querySelectorAll('link[rel="canonical"],link[rel="alternate"]').forEach(function(n){var h=n.getAttribute("href")||"";if(h===main||h.indexOf(main+"/")===0)n.setAttribute("href",${JSON.stringify(MIRROR_ORIGIN)}+h.slice(main.length))})}}catch(e){}`;
const themeBoot = `try{if(localStorage.getItem("yaronetic.theme.auto")==="1")localStorage.setItem("yaronetic.theme",matchMedia("(prefers-color-scheme: light)").matches?"light":"dark");if(localStorage.getItem("yaronetic.theme")==="light")document.documentElement.classList.add("light")}catch(e){}try{var bg=${JSON.stringify(PAPER_BG)},p=localStorage.getItem("yaronetic.paper");if(p==="dots")p="warm";if(p==="hatch")p="edge";if(!Object.prototype.hasOwnProperty.call(bg,p))p="plain";if(p!=="plain")document.documentElement.dataset.paper=p;var tc=bg[p][document.documentElement.classList.contains("light")?1:0];document.documentElement.style.backgroundColor=tc;var tm=document.querySelector('meta[name="theme-color"]');if(tm)tm.setAttribute("content",tc)}catch(e){}try{var ua=navigator.userAgent||"";var android=/(?:^|\\s)vvvionApp\\//.test(ua);var desktop=!android&&new RegExp(${JSON.stringify(DESKTOP_UA_SOURCE)},"u").test(ua);if(!desktop&&!android&&window.VvvionDesktop&&window.VvvionDesktop.isDesktop===true&&(window.VvvionDesktop.platform==="windows"||window.VvvionDesktop.platform==="linux"))desktop=true;if(desktop)document.documentElement.classList.add("vv-desktop");if(window.VvvionDesktop&&window.VvvionDesktop.has&&window.VvvionDesktop.has("bars"))document.documentElement.classList.add("vv-desktop-bars");if(/\\bVVVionShell\\/2\\b/.test(ua))document.documentElement.classList.add("vv-native-bars")}catch(e){}try{var h=window.__REACT_DEVTOOLS_GLOBAL_HOOK__;if(h){if(!h.renderers||typeof h.renderers.forEach!="function")h.renderers=new Map();if(typeof h.inject!="function")h.inject=function(){return 0};if(typeof h.onCommitFiberRoot!="function")h.onCommitFiberRoot=function(){};if(typeof h.onCommitFiberUnmount!="function")h.onCommitFiberUnmount=function(){}}}catch(e){}`;

export const Route = createRootRoute({
  notFoundComponent: NotFoundPage,
  validateSearch: (search: Record<string, unknown>): { lang?: Lang } => {
    const lang = normalizeLang(search.lang);
    return lang ? { lang } : {};
  },
  search: { middlewares: [retainSearchParams(["lang"])] },
  loader: () => documentPreferences(),
  head: ({ match, matches }) => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content" },
      { name: "theme-color", content: "#0c0c0e" },
      { name: "application-name", content: "vvvion.space" },
      { property: "og:locale", content: localeOf(documentHeadLang(match.search.lang, matches)) },
      { name: "apple-mobile-web-app-title", content: "VVVion" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "black" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "format-detection", content: "telephone=no" },
    ],
    links: [
      // Self-hosted fonts (public/fonts, see styles.css). Preload only the main body text faces.
      { rel: "preload", as: "font", type: "font/woff2", href: "/fonts/madefor-text-cyrillic.3a5e11e920.woff2", crossOrigin: "anonymous" },
      { rel: "preload", as: "font", type: "font/woff2", href: "/fonts/madefor-text-latin.2e821f2106.woff2", crossOrigin: "anonymous" },
      { rel: "icon", href: "/favicon.ico?v=2", sizes: "48x48" },
      { rel: "icon", type: "image/png", sizes: "192x192", href: "/icon-192.png?v=2" },
      { rel: "icon", type: "image/svg+xml", href: "/favicon.svg?v=2" },
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "apple-touch-icon", sizes: "180x180", href: "/apple-touch-icon.png?v=2" },
    ],
  }),
  component: RootDocument,
});

function RootDocument() {
  const preferences = Route.useLoaderData();
  return <LangProvider {...preferences}><DocumentShell regional={preferences.regional} regionPreference={preferences.regionPreference} yandexMetrica={preferences.yandexMetrica} /></LangProvider>;
}

function DocumentShell({ regional, regionPreference, yandexMetrica }: { regional: boolean; regionPreference: RegionPreference; yandexMetrica: boolean }) {
  const lang = useLang();
  return (
    <html lang={lang} data-regional={regional} data-region-preference={regionPreference} data-yandex-metrica={yandexMetrica || undefined} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: apiHostBoot }} />
        <HeadContent />
        <script dangerouslySetInnerHTML={{ __html: mirrorCanonical }} />
        {(LANGS.filter((code) => code !== lang) as Lang[]).map((code) => (
          <meta key={code} property="og:locale:alternate" content={localeOf(code)} />
        ))}
        <script dangerouslySetInnerHTML={{ __html: themeBoot }} />
      </head>
      <body>
        {import.meta.env.DEV && <PreviewHostBridge />}
        <Pwa />
        <PickSheet />
        <AuthProvider>
          <AppBridgeHost />
          <PersonCardHost />
          <PetHost />
          <AccountPanelHost />
          <AlarmHost />
          <CallLayer />
          <PhotoEditorHost />
          <PullRefresh>
            <Outlet />
          </PullRefresh>
          <MusicDockHost />
          <ToastStack />
        </AuthProvider>
        <Scripts />
      </body>
    </html>
  );
}
