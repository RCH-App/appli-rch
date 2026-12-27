// Service worker : fait fonctionner l'appli hors-ligne
const V = "rch-v3";
const COQUILLE = ["./", "index.html", "manifest.webmanifest", "config.js", "icon-192.png", "icon-512.png"];
self.addEventListener("install", e => { e.waitUntil(caches.open(V).then(c => c.addAll(COQUILLE))); self.skipWaiting(); });
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))));
  self.clients.claim();
});
const garder = (req, rep) => { const c = rep.clone(); caches.open(V).then(x => x.put(req, c)); return rep; };
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  const u = new URL(e.request.url);
  if (u.origin !== location.origin) return;
  if (/(data|manuel)\.json$|\/config\.js$/.test(u.pathname)) {
    // données : réseau d'abord, cache si hors-ligne
    e.respondWith(fetch(e.request).then(r => garder(e.request, r)).catch(() => caches.match(e.request)));
    return;
  }
  // appli : cache d'abord, mise à jour en arrière-plan
  e.respondWith(caches.match(e.request).then(m => {
    const n = fetch(e.request).then(r => garder(e.request, r)).catch(() => m);
    return m || n;
  }));
});

// Notifications push : affichage et clic
self.addEventListener("push", e => {
  let d = {};
  try { d = e.data.json(); } catch (_) { d = { titre: "RC Hérouvillais", texte: e.data ? e.data.text() : "" }; }
  e.waitUntil(self.registration.showNotification(d.titre || "RC Hérouvillais", {
    body: d.texte || "", icon: "icon-192.png", badge: "icon-192.png", data: { url: "./#actus" }
  }));
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: "window", includeUncontrolled: true }).then(l => {
    for (const c of l) { if ("focus" in c) { if (c.navigate) c.navigate("./#actus"); return c.focus(); } }
    return clients.openWindow("./#actus");
  }));
});
