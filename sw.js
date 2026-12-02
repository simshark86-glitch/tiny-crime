// Service worker di Tiny Crime: rende il gioco installabile come app e tiene
// una copia dei file del gioco per aprirlo anche con la rete lenta.
// Prima si chiede sempre la versione nuova; la copia serve solo se la rete manca.
// La mappa (Mapbox) e Three.js arrivano da fuori e non passano da qui.
const CACHE = "tinycrime-v14";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
        return res;
      })
      .catch(() => caches.match(e.request))
  );
});
