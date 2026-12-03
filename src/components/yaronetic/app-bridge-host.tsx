import { useEffect, useRef } from "react";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { appHas, appNotify, initAppBridge, isApp, nativeShell } from "@/lib/app-bridge";
import { androidShellFrom, androidShellPath, notifyAndroidRoute } from "@/lib/android-shell";
import { destinationFor, parseSitePath, type AppSearch } from "@/lib/app-nav";
import { getBearerToken } from "@/lib/auth/client";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { useLang } from "@/lib/lang";
import { getMegaOffer } from "@/lib/social/mega";
import { getPremium } from "@/lib/social/premium";

function authHeaders() {
  const headers = new Headers({ "content-type": "application/json" });
  const token = getBearerToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  return headers;
}

function daysLeft(until: string | null) {
  if (!until) return null;
  const ms = new Date(until).getTime() - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return null;
  return Math.ceil(ms / 86_400_000);
}

export function AppBridgeHost() {
  const navigate = useNavigate();
  const router = useRouter();
  const lang = useLang();
  const { user, isPending } = useCurrentUserState();
  const userId = user?.id ?? null;
  const langRef = useRef(lang);
  const userRef = useRef(userId);
  const reminded = useRef("");
  langRef.current = lang;
  userRef.current = userId;

  useEffect(() => {
    try {
      const stored = Number(localStorage.getItem("vv.lowend") || "0");
      if (stored > 0 && Date.now() - stored < 7 * 86_400_000) document.documentElement.classList.add("vv-lowend");
    } catch {
      /* private mode */
    }
    window.__vvvionNavigate = (path: string) => {
      const dest = destinationFor(path);
      if (dest) {
        if (dest.search.desktop === "account" && window.location.pathname === "/" &&
            new URLSearchParams(window.location.search).get("desktop") === "account") {
          window.dispatchEvent(new Event("vv-desktop-account"));
          return;
        }
        const search: AppSearch = langRef.current !== "ru" ? { ...dest.search, lang: langRef.current } : dest.search;
        void navigate({ to: "/", search });
        return;
      }
      const safe = parseSitePath(path);
      if (!safe || safe.startsWith("/api/")) return;
      window.history.pushState({}, "", safe);
      window.dispatchEvent(new PopStateEvent("popstate"));
    };
    initAppBridge(() => Boolean(userRef.current));
    const root = document.documentElement;
    const mode = window.matchMedia("(display-mode: standalone)");
    const markStandalone = () => {
      if (mode.matches) root.classList.add("vv-standalone");
    };
    markStandalone();
    mode.addEventListener("change", markStandalone);
    const applyKb = (open: boolean, height = 0) => {
      root.classList.toggle("vv-kb-open", open);
      const px = open ? `${Math.round(height)}px` : "0px";
      root.style.setProperty("--kb", isApp() && appHas("keyboard") ? "0px" : px);
      root.style.setProperty("--vv-kb", px);
    };
    const onKeyboard = (event: Event) => {
      const detail = (event as CustomEvent<{ open?: boolean; height?: number }>).detail;
      applyKb(Boolean(detail?.open), Number(detail?.height) || 0);
    };
    const viewport = window.visualViewport;
    const onViewport = () => {
      if (!viewport || (isApp() && appHas("keyboard"))) return;
      const inset = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
      applyKb(inset > 150, inset);
    };
    window.addEventListener("vvvion-app-keyboard", onKeyboard);
    viewport?.addEventListener("resize", onViewport);
    viewport?.addEventListener("scroll", onViewport);
    window.addEventListener("focusin", onViewport);
    return () => {
      mode.removeEventListener("change", markStandalone);
      window.removeEventListener("vvvion-app-keyboard", onKeyboard);
      viewport?.removeEventListener("resize", onViewport);
      viewport?.removeEventListener("scroll", onViewport);
      window.removeEventListener("focusin", onViewport);
    };
  }, [navigate]);

  useEffect(() => {
    if (!androidShellFrom(navigator.userAgent)) return;
    const go = (input: string) => {
      const path = androidShellPath(input);
      if (!path) return false;
      if (path === "/shop") {
        void navigate({ to: "/", search: { place: "shop", lang: langRef.current } });
      } else {
        router.history.push(path);
      }
      return true;
    };
    let frame = 0;
    const report = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        const { pathname, search, hash } = window.location;
        notifyAndroidRoute(window.VvvionApp, pathname + search + hash, document.title);
      });
    };
    let bridge: Window["VvvionApp"];
    const attach = () => {
      bridge = window.VvvionApp;
      try {
        if (bridge) bridge.navigate = go;
      } catch {
        // The native bridge may be unavailable during a WebView reload.
      }
      report();
    };
    const unsubscribe = router.subscribe("onResolved", report);
    window.addEventListener("vvvion-app-ready", attach);
    attach();
    return () => {
      unsubscribe();
      window.removeEventListener("vvvion-app-ready", attach);
      window.cancelAnimationFrame(frame);
      if (bridge?.navigate === go) delete bridge.navigate;
    };
  }, [navigate, router]);

  useEffect(() => {
    initAppBridge(() => Boolean(userId));
    if (!userId || isPending) return;
    if (nativeShell() && reminded.current !== userId) {
      reminded.current = userId;
      void Promise.all([getPremium().catch(() => null), getMegaOffer().catch(() => null)]).then(([premium, mega]) => {
        const note = (id: string, title: string, until: string | null, url: string) => {
          const days = daysLeft(until);
          if (days == null || days > 3) return;
          const word = days === 1 ? "день" : days < 5 ? "дня" : "дней";
          appNotify({
            id,
            channel: "subs",
            title,
            body: days === 1 ? `${title} закончится завтра` : `Подписка заканчивается через ${days} ${word}`,
            url,
            onlyWhenBackground: false,
          });
        };
        note("sub:premium", "Премиум", premium?.until ?? null, "/c/shop");
        note("sub:mega", "MegaDisk", mega?.until ?? null, "/disk");
      });
    }
    const ping = () => {
      if (document.visibilityState === "hidden") return;
      void fetch("/api/push/seen", { method: "POST", credentials: "same-origin", headers: authHeaders() }).catch(() => undefined);
    };
    ping();
    const timer = window.setInterval(ping, 20_000);
    document.addEventListener("visibilitychange", ping);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", ping);
    };
  }, [userId, isPending]);

  return null;
}
