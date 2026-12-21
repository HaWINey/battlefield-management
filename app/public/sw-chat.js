/*
 * Service worker du chat — notifications seulement (aucune mise en cache de pages).
 * La poussée reçue est VIDE (le service de Google/Apple ne voit rien) : on demande l'aperçu
 * au CRM avec la session de l'appareil, puis on l'affiche.
 * Porte-à-porte (plan 18, T4.1) : la partie hors ligne de l'appli vendeur /terrain vit dans /sw-terrain.js, importée
 * ici (une seule inscription à la portée « / ») ; elle ne touche aucune requête des autres pages.
 */
try { importScripts("/sw-m.js"); } catch (_) { /* appli de terrain /m hors ligne (L5-07) : facultative ; EN PREMIER (ouvre « /dashboard » hors ligne) */ }
try {
  importScripts("/sw-terrain.js");
} catch (_) {
  /* le chat doit continuer de fonctionner même si la partie terrain manque */
}
try { importScripts("/sw-urgence.js"); } catch (_) { /* page En cas d'urgence hors ligne (Camions et santé-sécurité) : facultative */ }
try { importScripts("/sw-releve.js"); } catch (_) { /* relevé hors ligne (croquis, ruban) : facultatif */ }
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (e) => {
  e.waitUntil(
    (async () => {
      let d = { titre: "Battlefield", corps: "Nouveau message", url: "/chat", tag: "chat" };
      try {
        const r = await fetch("/api/chat/push/apercu", { credentials: "include", cache: "no-store" });
        if (r.ok) d = { ...d, ...(await r.json()) };
      } catch (_) {}
      await self.registration.showNotification(d.titre, { body: d.corps, tag: d.tag, renotify: true, data: { url: d.url }, icon: "/icon.svg", badge: "/icon.svg" });
    })(),
  );
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || "/chat", self.location.origin).href;
  e.waitUntil(
    (async () => {
      const fenetres = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const f of fenetres) {
        if (new URL(f.url).origin === self.location.origin && "focus" in f) {
          await f.focus();
          return f.navigate(url);
        }
      }
      return self.clients.openWindow(url);
    })(),
  );
});
