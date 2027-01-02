const CACHE = "vvvion-shell-11";
/** Photos of chats, faces and covers: shown at once the next time, in the very quality they came in. Leaves with the account ("clear"). */
const PICTURES = "vvvion-pictures-1";
const PICTURES_MOST = 1500, PICTURE_BIG = 15 * 1024 * 1024, PICTURE_DAYS = 30;
/** Uploaded songs heard often; the page puts them here (src/lib/player/kept.ts). */
const SONGS = "vvvion-songs-1";
let keptSongs = null;
const loadSongs = () => (keptSongs = caches.has(SONGS).then((there) => (there ? caches.open(SONGS).then((cache) => cache.keys()) : []))
  .then((keys) => new Set(keys.map((key) => { const url = new URL(key.url); return url.pathname + url.search; })), () => new Set()));
function songKey(url, request) {
  if (request.headers.has("x-keep") || (request.destination !== "audio" && request.destination !== "video")) return "";
  return /^\/api\/(?:music|mega|disk)\/[\w-]+$/.test(url.pathname) && !url.searchParams.has("info") ? url.pathname + (url.searchParams.get("view") === "1" ? "?view=1" : "") : "";
}
async function songFirst(request, key) {
  const have = await (keptSongs || loadSongs());
  const hit = have.has(key) ? await caches.open(SONGS).then((cache) => cache.match(key)).catch(() => undefined) : undefined;
  if (!hit) return fetch(request);
  const sound = await hit.blob(), type = hit.headers.get("content-type") || "audio/mpeg";
  const asked = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get("range") || "");
  if (!asked || (!asked[1] && !asked[2])) return new Response(sound, { headers: { "content-type": type, "content-length": String(sound.size), "accept-ranges": "bytes" } });
  const start = asked[1] ? Number(asked[1]) : Math.max(0, sound.size - Number(asked[2])), end = asked[1] && asked[2] ? Math.min(Number(asked[2]), sound.size - 1) : sound.size - 1;
  if (start > end) return new Response(null, { status: 416, headers: { "content-range": `bytes */${sound.size}` } });
  return new Response(sound.slice(start, end + 1, type), { status: 206, headers: { "content-type": type, "content-length": String(end - start + 1), "content-range": `bytes ${start}-${end}/${sound.size}`, "accept-ranges": "bytes" } });
}
const MAIN_HOSTS = new Set(["vvvion.space", "www.vvvion.space"]);
const SHELL = ["/offline.html", "/favicon.svg", "/favicon.ico", "/manifest.webmanifest", "/icon-192.png", "/icon-512.png", "/icon-maskable-512.png", "/brand/mark.svg", "/brand/logo.webp", "/brand/logo-light.webp"];
const PUBLIC_PAGES = new Set(["/", "/about", "/updates", "/login", "/offline.html"]);

function isPublicPage(pathname) {
  if (PUBLIC_PAGES.has(pathname)) return true;
  return /^\/c\/(messages|feed|play|services|disk|bank|shop)$/.test(pathname);
}

/** Only addresses whose picture never changes: a new picture always gets a new address. */
function pictureKey(url, request) {
  if (request.destination !== "image" || request.headers.has("range")) return "";
  const path = url.pathname, versioned = url.searchParams.has("v");
  const lasting = /^\/api\/(?:circle-file|post-file|sticker)\/[\w-]+$/.test(path) || (versioned && /^\/api\/(?:avatar\/[\w-]+|music\/(?:cover|artist))$/.test(path)) || (path === "/api/link-preview" && url.searchParams.has("image"));
  if (!lasting) return "";
  const key = new URL(url.href);
  key.searchParams.delete("t");
  return key.href;
}

async function pictureFirst(request, key) {
  const cache = await caches.open(PICTURES).catch(() => null);
  const hit = await cache?.match(key).catch(() => undefined);
  if (hit && Date.now() - Number(hit.headers.get("x-kept") || 0) < PICTURE_DAYS * 86_400_000) return hit;
  let response;
  try { response = await fetch(request); } catch (error) { if (hit) return hit; throw error; }
  const size = Number(response.headers.get("content-length") || 0);
  if (cache && response.status === 200 && response.type === "basic" && (response.headers.get("content-type") || "").startsWith("image/") && size <= PICTURE_BIG) {
    const copy = response.clone(), headers = new Headers(copy.headers);
    headers.set("x-kept", String(Date.now()));
    void cache.put(key, new Response(copy.body, { status: 200, headers })).then(() => tidyPictures(cache)).catch(() => undefined);
  }
  return response;
}
let tidying = 0;
/** The oldest leave first; looked at once in fifty new pictures. */
async function tidyPictures(cache) {
  tidying += 1;
  if (tidying % 50 !== 1) return;
  const keys = await cache.keys();
  for (const old of keys.slice(0, Math.max(0, keys.length - PICTURES_MOST))) await cache.delete(old);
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
  if (event.data?.type === "songs") { event.waitUntil(loadSongs()); return; }
  if (event.data?.type !== "clear") return;
  keptSongs = Promise.resolve(new Set());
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
  const picture = pictureKey(url, request);
  if (picture) { event.respondWith(pictureFirst(request, picture)); return; }
  const song = songKey(url, request);
  if (song) { event.respondWith(songFirst(request, song)); return; }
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
    silent: payload.quiet === true,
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
