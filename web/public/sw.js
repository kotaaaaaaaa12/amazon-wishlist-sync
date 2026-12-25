// React frontend shell. Bump CACHE_NAME whenever the precache list or the
// caching strategy changes; activate deletes every other cache, including
// the previous vanilla app's wishlist-shell-v6-14-* caches, so a stale
// old app (public/app.js / public/style.css) can never be served again.
// Hashed Vite assets under /assets/ are runtime-cached network-first.
const CACHE_NAME = "wishlist-shell-v7-react-1";
const SHELL = [
  "/",
  "/index.html",
  "/manifest.webmanifest",
  "/icon.svg",
  "/apple-touch-icon.png",
  "/icon-512.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    Promise.all([
      caches.keys().then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      ),
      self.registration.navigationPreload?.enable?.()
    ])
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  event.respondWith((async () => {
    try {
      const response = request.mode === "navigate"
        ? (await event.preloadResponse) || await fetch(request)
        : await fetch(request);

      if (response.ok) {
        const copy = response.clone();
        void caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
      }
      return response;
    } catch {
      const cached = await caches.match(request);
      if (cached) return cached;
      if (request.mode === "navigate") return caches.match("/");
      return Response.error();
    }
  })());
});
