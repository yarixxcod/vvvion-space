const CACHE = "vvvion-shell-9";
const MAIN_HOSTS = new Set(["vvvion.space", "www.vvvion.space"]);
const SHELL = ["/offline.html", "/favicon.svg", "/favicon.ico", "/manifest.webmanifest", "/icon-192.png", "/icon-512.png", "/icon-maskable-512.png", "/brand/mark.svg", "/brand/logo.webp", "/brand/logo-light.webp"];
const PUBLIC_PAGES = new Set(["/", "/about", "/updates", "/login", "/offline.html"]);

function isPublicPage(pathname) {
  if (PUBLIC_PAGES.has(pathname)) return true;
  return /^\/c\/(messages|feed|play|services|disk|bank|shop)$/.test(pathname);
}

function isHtml(response) {
  const type = response.headers.get("content-type") || "";
  return type.includes("text/html");
}

function isAsset(url, request) {
  if (!url.pathname.startsWith("/assets/")) return false;
  const dest = request.destination;
  return dest === "script" || dest === "style" || dest === "font" || dest === "image" || dest === "";
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith("vvvion-shell-") && key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  if (event.data?.type !== "clear") return;
  event.waitUntil(
    Promise.all([
      caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith("vvvion-")).map((key) => caches.delete(key)))),
      self.registration.getNotifications().then((items) => items.filter((item) => item.tag.startsWith("vvvion-browser:")).forEach((item) => item.close())),
    ]),
  );
});

self.addEventListener("fetch", (event) => {
  if (self.location.hostname === "api.vvvion.space") {
    event.waitUntil(self.registration.unregister());
    return;
  }
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.protocol !== "https:" && url.protocol !== "http:") return;
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/_server") || url.pathname.startsWith("/auth")) return;

  if (isAsset(url, request)) {
    event.respondWith(assetFirst(request));
    return;
  }

  if (request.mode === "navigate") {
    // Direct main-site navigations must reach the regional routing middleware
    // as browser navigations, including its cross-origin HTTP redirect.
    if (MAIN_HOSTS.has(url.hostname) && self.navigator.onLine !== false) return;
    const publicPage = isPublicPage(url.pathname) && !url.searchParams.has("place");
    event.respondWith(
      fetch(request)
        .then(async (response) => {
          if ([502, 503, 504].includes(response.status)) return (await caches.match("/offline.html")) || response;
          if (response.status === 200 && response.type === "basic" && publicPage && isHtml(response)) {
            const copy = response.clone();
            void caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => undefined);
          }
          return response;
        })
        .catch(async () => (publicPage ? await caches.match(request) : null) || (await caches.match("/offline.html")) || Response.error()),
    );
    return;
  }

  if (!SHELL.includes(url.pathname)) return;

  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const hit = await cache.match(request);
      const network = fetch(request)
        .then((response) => {
          if (response.status === 200 && response.type === "basic" && !isHtml(response)) void cache.put(request, response.clone());
          return response;
        })
        .catch(() => hit || Response.error());
      return hit || network;
    }),
  );
});

async function assetFirst(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request);
  if (hit && !isHtml(hit)) return hit;
  try {
    const response = await fetch(request);
    if (response.status === 200 && response.type === "basic" && !isHtml(response)) {
      void cache.put(request, response.clone());
    }
    return response;
  } catch (error) {
    if (hit) return hit;
    throw error;
  }
}

// Browser Web Push only; Android FCM is handled by the installed app.
self.addEventListener("push", (event) => {
  if (!event.data) return;
  let payload;
  try { payload = event.data.json(); } catch { return; }
  if (!payload || typeof payload.body !== "string" || typeof payload.id !== "string") return;
  const target = browserPushTarget(payload.url);
  event.waitUntil(self.registration.showNotification("VVVion", {
    body: payload.body.slice(0, 120),
    tag: `vvvion-browser:${payload.id.slice(0, 120)}`,
    icon: "/icon-192.png",
    data: { target },
  }));
});

function browserPushTarget(raw) {
  if (typeof raw !== "string" || !raw.startsWith("/") || raw.startsWith("//") || /[\s\\]/.test(raw)) return "/";
  try {
    const url = new URL(raw, self.location.origin);
    return url.origin === self.location.origin ? url.pathname + url.search + url.hash : "/";
  } catch { return "/"; }
}

self.addEventListener("notificationclick", (event) => {
  if (!event.notification.tag.startsWith("vvvion-browser:")) return;
  event.notification.close();
  const target = new URL(browserPushTarget(event.notification.data?.target), self.location.origin).href;
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
    const existing = clients.find((client) => client.url === target);
    return existing ? existing.focus() : self.clients.openWindow(target);
  }));
});
