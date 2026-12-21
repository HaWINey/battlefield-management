/*
 * Module Camions et santé-sécurité (étape c, 2026-12-11) — partie « urgence » du service worker, IMPORTÉE par /sw-chat.js
 * (importScripts), comme /sw-terrain.js. Rien ici ne touche une requête des autres pages du CRM.
 *
 * But : la page « En cas d'urgence » (/m/urgence) et le rapport d'accident (/m/sst/accident/…) s'ouvrent SANS RÉSEAU.
 * - pages : réseau d'abord, copie gardée ; hors ligne → la copie.
 * - statique : fichiers /_next/static/ demandés par ces pages (noms à empreinte : cache d'abord).
 * - message « urgence:garder » (envoyé par la page, app/(app)/m/urgence/hors-ligne.tsx) : garde la page courante et les
 *   fichiers statiques qu'elle a déjà chargés (premier passage, avant que le service worker ne contrôle la page).
 * Caches au préfixe « flotte-urgence- », effacés quand une de ces pages renvoie à /login (déconnexion).
 */
(function () {
  const V = "v1";
  const C = { page: "flotte-urgence-page-" + V, statique: "flotte-urgence-statique-" + V };
  const ACTUELS = Object.values(C);
  const MAX_STATIQUE = 400;
  const MAX_PAGES = 30;

  function estPageGardee(p) {
    return p === "/m/urgence" || p === "/m/sst/accident" || p.startsWith("/m/sst/accident/");
  }

  self.addEventListener("activate", (e) => {
    e.waitUntil(
      caches.keys().then((noms) => Promise.all(noms.filter((n) => n.startsWith("flotte-urgence-") && !ACTUELS.includes(n)).map((n) => caches.delete(n)))),
    );
  });

  async function borner(nom, max) {
    const c = await caches.open(nom);
    const cles = await c.keys();
    if (cles.length > max) await Promise.all(cles.slice(0, cles.length - max).map((k) => c.delete(k)));
  }

  async function effacer() {
    const noms = await caches.keys();
    await Promise.all(noms.filter((n) => n.startsWith("flotte-urgence-")).map((n) => caches.delete(n)));
  }

  async function page(req, chemin) {
    const cache = await caches.open(C.page);
    try {
      const r = await fetch(req);
      const fin = new URL(r.url).pathname;
      if (fin === "/login") await effacer();
      else if (r.ok && !r.redirected && estPageGardee(fin)) {
        await cache.put(chemin, r.clone());
        if (Math.random() < 0.1) borner(C.page, MAX_PAGES);
      }
      return r;
    } catch (err) {
      const hit = await cache.match(chemin);
      if (hit) return hit;
      throw err;
    }
  }

  async function statique(req) {
    const cache = await caches.open(C.statique);
    const hit = await cache.match(req, { ignoreVary: true });
    if (hit) return hit;
    const r = await fetch(req);
    if (r.ok && r.status === 200) {
      await cache.put(req, r.clone());
      if (Math.random() < 0.05) borner(C.statique, MAX_STATIQUE);
    }
    return r;
  }

  function demandeParUrgence(req) {
    try {
      return estPageGardee(new URL(req.referrer).pathname);
    } catch (_) {
      return false;
    }
  }

  async function garder(chemin, statiques) {
    if (estPageGardee(chemin)) {
      try {
        const r = await fetch(chemin, { credentials: "include", cache: "no-store" });
        if (r.ok && !r.redirected && estPageGardee(new URL(r.url).pathname)) await (await caches.open(C.page)).put(chemin, r);
      } catch (_) {
        /* hors ligne : rien à faire */
      }
    }
    const cache = await caches.open(C.statique);
    for (const u of (statiques || []).slice(0, 200)) {
      try {
        const url = new URL(u, self.location.origin);
        if (url.origin !== self.location.origin || !url.pathname.startsWith("/_next/static/")) continue;
        if (await cache.match(url.href, { ignoreVary: true })) continue;
        const r = await fetch(url.href, { credentials: "same-origin" });
        if (r.ok && r.status === 200) await cache.put(url.href, r);
      } catch (_) {
        /* fichier manquant : ignoré */
      }
    }
  }

  self.addEventListener("message", (e) => {
    const d = e.data;
    if (d && d.type === "urgence:garder" && typeof d.page === "string") e.waitUntil(garder(d.page, Array.isArray(d.statiques) ? d.statiques : []));
  });

  self.addEventListener("fetch", (e) => {
    const req = e.request;
    if (req.method !== "GET") return;
    const url = new URL(req.url);
    if (url.origin !== self.location.origin) return;
    const p = url.pathname;
    if (req.mode === "navigate") {
      if (estPageGardee(p)) return e.respondWith(page(req, p));
      return;
    }
    if (p.startsWith("/_next/static/") && demandeParUrgence(req)) return e.respondWith(statique(req));
  });
})();
