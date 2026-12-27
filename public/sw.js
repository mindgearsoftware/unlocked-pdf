// Offline support for the whole site (hub and every tool), so it sits at the site root (/unlocked/) and its scope is
// that folder. Tool code, PDF.js's data files and fonts are cached after the first visit. Documents never pass
// through here: they are read straight from the chosen file, in the browser.
const CACHE = "unlocked-v7";
const BASE = new URL("./", self.location.href).pathname;
// the hub's language pages (bg/, hu/...): the build writes the list here
const LANG_PAGES = [];
// the scripts and styles the hub and the editor pages load first (the files of the first visit, fetched before this
// worker was there): the build writes the list here too
const ASSETS = [];
const PAGES = [BASE, BASE + "pdf/", ...LANG_PAGES.map((p) => BASE + p)];
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll([...PAGES, ...ASSETS, BASE + "fonts/NotoSans-Regular.ttf", BASE + "fonts/NotoSans-Bold.ttf"])));
  self.skipWaiting();
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))));
  self.clients.claim();
});
// "pdf", "pdf/index.html" and "pdf/?x" are all the editor page: one cache entry per page
const pageKey = (url) => {
  const p = new URL(url).pathname.replace(/index\.html$/, "");
  return p.endsWith("/") ? p : p + "/";
};
self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  // only this site's own files: the rest of the domain is not ours to cache
  if (req.method !== "GET" || url.origin !== location.origin || !url.pathname.startsWith(BASE)) return;
  // pages: network first (to get new versions), cache when offline; fingerprinted assets: cache first
  if (req.mode === "navigate") {
    const key = pageKey(req.url);
    e.respondWith(fetch(req).then((r) => {
      if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(key, copy)); }
      return r;
    }).catch(() => caches.match(key).then((hit) => hit || caches.match(BASE))));
    return;
  }
  e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((r) => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
    return r;
  })));
});
