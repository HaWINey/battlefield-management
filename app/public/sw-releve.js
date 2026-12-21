/*
 * Relevé de mesures HORS LIGNE (chantier REEKON, lot I, plan § 11) — partie « relevé » du service worker, IMPORTÉE par
 * /sw-chat.js (importScripts), comme /sw-terrain.js et /sw-urgence.js : une seule inscription à la portée « / ».
 * Rien ici ne touche une requête qui n'est pas celle d'une page du relevé ou d'un fichier statique demandé par elle.
 *
 * Pages gardées : /fiches/<id>/croquis (le croquis d'UNE fiche : chaque fiche a sa propre copie, à sa propre adresse)
 * et /fiches/ruban (brancher / essayer le ruban).
 * - pages      : réseau d'abord ; copie gardée si la réponse est une vraie page 200 de cette adresse (jamais une
 *                redirection vers /login, jamais une erreur) ; hors ligne → la copie de CETTE adresse, sinon l'erreur.
 * - statique   : /_next/static/ demandés par ces pages (noms à empreinte : cache d'abord).
 * - JAMAIS : réponses d'API (/api/…), requêtes POST (actions serveur, en-tête Next-Action), données RSC de navigation
 *            (en-tête RSC / paramètre _rsc) ni préchargements : ils passent au réseau sans copie.
 * - message « releve:garder » (envoyé par la page, terrain/garder-releve.tsx) : garde la page courante et les fichiers
 *   statiques qu'elle a déjà chargés (premier passage, avant que le service worker ne contrôle la page).
 * - message « releve:effacer » : efface tout (déconnexion volontaire).
 * Caches au préfixe « releve- », version V : une version changée efface les anciennes à l'activation. Effacés aussi
 * quand une de ces pages renvoie à /login (déconnexion : la copie d'une fiche ne reste pas sur un appareil déconnecté).
 */
(function () {
  const V = "v1";
  const PREFIXE = "releve-";
  const C = { page: PREFIXE + "page-" + V, statique: PREFIXE + "statique-" + V };
  const ACTUELS = Object.values(C);
  const MAX_PAGES = 40;
  const MAX_STATIQUE = 400;

  function estPageGardee(p) {
    return p === "/fiches/ruban" || /^\/fiches\/[A-Za-z0-9_-]{6,64}\/croquis$/.test(p);
  }

  self.addEventListener("activate", (e) => {
    e.waitUntil(
      caches.keys().then((noms) => Promise.all(noms.filter((n) => n.startsWith(PREFIXE) && !ACTUELS.includes(n)).map((n) => caches.delete(n)))),
    );
  });

  async function borner(nom, max) {
    const c = await caches.open(nom);
    const cles = await c.keys();
    if (cles.length > max) await Promise.all(cles.slice(0, cles.length - max).map((k) => c.delete(k)));
  }

  async function effacer() {
    const noms = await caches.keys();
    await Promise.all(noms.filter((n) => n.startsWith(PREFIXE)).map((n) => caches.delete(n)));
  }

  /** Vraie page HTML de l'adresse demandée (pas une redirection, pas une erreur, pas « no-store » d'un tiers). */
  function bonneCopie(r, chemin) {
    if (!r || !r.ok || r.status !== 200 || r.redirected || r.type === "opaque") return false;
    try {
      if (new URL(r.url).pathname !== chemin) return false;
    } catch (_) {
      return false;
    }
    return (r.headers.get("content-type") || "").includes("text/html");
  }

  async function page(req, chemin) {
    const cache = await caches.open(C.page);
    try {
      const r = await fetch(req);
      const fin = new URL(r.url).pathname;
      if (fin === "/login") await effacer();
      else if (bonneCopie(r, chemin)) {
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
    if (r.ok && r.status === 200 && r.type !== "opaque") {
      await cache.put(req, r.clone());
      if (Math.random() < 0.05) borner(C.statique, MAX_STATIQUE);
    }
    return r;
  }

  function demandeParReleve(req) {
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
        if (new URL(r.url).pathname === "/login") await effacer();
        else if (bonneCopie(r, chemin)) await (await caches.open(C.page)).put(chemin, r);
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
    if (!d) return;
    if (d.type === "releve:garder" && typeof d.page === "string") e.waitUntil(garder(d.page, Array.isArray(d.statiques) ? d.statiques : []));
    else if (d.type === "releve:effacer") e.waitUntil(effacer());
  });

  self.addEventListener("fetch", (e) => {
    const req = e.request;
    if (req.method !== "GET") return; // actions serveur (POST + Next-Action) : jamais touchées
    const url = new URL(req.url);
    if (url.origin !== self.location.origin) return;
    const p = url.pathname;
    if (p.startsWith("/api/")) return;
    if (req.headers.get("RSC") || req.headers.get("Next-Router-Prefetch") || req.headers.get("Next-Action") || url.searchParams.has("_rsc")) return;
    if (req.mode === "navigate") {
      if (estPageGardee(p) && !url.search) return e.respondWith(page(req, p));
      return;
    }
    if (p.startsWith("/_next/static/") && demandeParReleve(req)) return e.respondWith(statique(req));
  });
})();
