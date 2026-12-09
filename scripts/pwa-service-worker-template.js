const CACHE_PREFIX = "nexora-shell-";
const CACHE_NAME = __NEXORA_CACHE_NAME__;
const PRECACHE_URLS = __NEXORA_PRECACHE_URLS__;
const PRECACHE_PATHS = new Set(PRECACHE_URLS.map((url) => new URL(url, self.registration.scope).pathname));
const APP_SHELL_URL = new URL("./", self.registration.scope).toString();
const INDEX_URL = new URL("index.html", self.registration.scope).toString();

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(PRECACHE_URLS);
  })());
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") {
    void self.skipWaiting();
  }
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const cacheNames = await caches.keys();
    await Promise.all(cacheNames
      .filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      try {
        const response = await fetch(request);
        if (response.ok) await cache.put(APP_SHELL_URL, response.clone());
        return response;
      } catch {
        return (await cache.match(APP_SHELL_URL))
          ?? (await cache.match(INDEX_URL))
          ?? Response.error();
      }
    })());
    return;
  }

  if (!PRECACHE_PATHS.has(url.pathname) && !url.pathname.startsWith("/assets/") && !url.pathname.startsWith("/fonts/")) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request, { ignoreVary: true });
    if (cached) return cached;

    try {
      const response = await fetch(request);
      if (response.ok) await cache.put(request, response.clone());
      return response;
    } catch {
      return Response.error();
    }
  })());
});
