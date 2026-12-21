/*
 * Lot 5 (L5-07) — l'appli de TERRAIN (/m/*) s'ouvre sans réseau. Partie « m » du service worker, IMPORTÉE par
 * /sw-chat.js (importScripts) comme /sw-terrain.js, /sw-urgence.js et /sw-releve.js : une seule inscription à la
 * portée « / ». Importée EN PREMIER (avant /sw-terrain.js) pour pouvoir ouvrir « / » et « /dashboard » hors ligne ;
 * elle ne prend donc QUE ses propres requêtes et laisse passer tout le reste (aucun respondWith en double).
 *
 * Ce qui est gardé (rien d'autre) :
 * - la dernière « Ma journée » (/m/jour, sans paramètre) de la personne connectée : réseau d'abord, copie gardée si la
 *   réponse est une vraie page 200 de /m/jour ; hors ligne (ou réseau muet plus de 8 s) → la copie, si elle a moins de
 *   4 jours. La page affiche alors « données de … » (app/(app)/m/jour/hors-ligne.tsx).
 * - les fichiers /_next/static/ demandés par les pages /m/* (noms à empreinte : cache d'abord ; une nouvelle version
 *   déployée demande d'autres noms, elle est donc servie dès qu'il y a du réseau).
 * Autres pages /m/* : réseau seulement (aucune copie : elles peuvent porter des montants ou les données d'autres
 * personnes) ; hors ligne → une petite page « Pas de réseau » SANS aucune donnée, avec un lien vers Ma journée.
 * « / » et « /dashboard » quand l'appareil se sait hors ligne (navigator.onLine faux) : comme /sw-terrain.js (page du
 * porte-à-porte gardée → /terrain), sinon copie de Ma journée → /m/jour. En ligne : laissés à /sw-terrain.js.
 * JAMAIS : réponses d'API (/api/…), requêtes POST (actions serveur, la file hors ligne s'en occupe), données RSC de
 * navigation (en-tête RSC, paramètre _rsc), préchargements ; /m/urgence et /m/sst/accident (laissés à /sw-urgence.js).
 * Pas de Background Sync (absent sur iPhone) : la file d'envoi se vide depuis la page (components/hors-ligne).
 *
 * Effacement : caches au préfixe « m-terrain- », version V (une version changée efface les anciennes à l'activation) ;
 * effacés quand /m/jour ne rend plus la page (redirection : session finie, autre rôle), quand la page de connexion
 * s'affiche (components/hors-ligne/effacer-copies.tsx), sur le message « m:effacer », et quand « m:garder » arrive
 * d'une autre personne que celle de la copie.
 */
(function () {
  const V = "v1";
  const PREFIXE = "m-terrain-";
  const C = { page: PREFIXE + "page-" + V, statique: PREFIXE + "statique-" + V };
  const ACTUELS = Object.values(C);
  const JOUR = "/m/jour";
  const CLE_UTILISATEUR = "/__m-terrain/utilisateur";
  const ENTETE_GARDE = "x-m-terrain-garde-le";
  const AGE_MAX_MS = 4 * 24 * 3600 * 1000;
  const DELAI_RESEAU_MS = 8000;
  const MAX_STATIQUE = 400;

  /** Pages laissées à /sw-urgence.js (même règle que son estPageGardee). */
  function pageUrgence(p) {
    return p === "/m/urgence" || p === "/m/sst/accident" || p.startsWith("/m/sst/accident/");
  }
  function estPageM(p) {
    return p.startsWith("/m/") && !pageUrgence(p);
  }
  function absolu(chemin) {
    return new URL(chemin, self.location.origin).href;
  }

  self.addEventListener("activate", (e) => {
    e.waitUntil(
      caches.keys().then((noms) => Promise.all(noms.filter((n) => n.startsWith(PREFIXE) && !ACTUELS.includes(n)).map((n) => caches.delete(n)))),
    );
  });

  async function effacer() {
    const noms = await caches.keys();
    await Promise.all(noms.filter((n) => n.startsWith(PREFIXE)).map((n) => caches.delete(n)));
  }

  async function borner(nom, max) {
    const c = await caches.open(nom);
    const cles = await c.keys();
    if (cles.length > max) await Promise.all(cles.slice(0, cles.length - max).map((k) => c.delete(k)));
  }

  /** Vraie page HTML de /m/jour (pas une redirection, pas une erreur). */
  function bonneCopie(r) {
    if (!r || !r.ok || r.status !== 200 || r.redirected || r.type === "opaque" || r.type === "opaqueredirect") return false;
    try {
      if (new URL(r.url).pathname !== JOUR) return false;
    } catch (_) {
      return false;
    }
    return (r.headers.get("content-type") || "").includes("text/html");
  }

  /** /m/jour a renvoyé ailleurs (connexion, autre rôle) : la copie n'appartient plus à cette session. */
  function redirige(r) {
    if (!r) return false;
    if (r.type === "opaqueredirect" || r.redirected) return true;
    try {
      return new URL(r.url).pathname !== JOUR;
    } catch (_) {
      return false;
    }
  }

  /** Garde la réponse (son corps est lu en arrière-plan : la page reste diffusée en continu). */
  async function garderCopie(r) {
    const h = new Headers(r.headers);
    h.set(ENTETE_GARDE, String(Date.now()));
    const copie = new Response(r.body, { status: 200, statusText: r.statusText, headers: h });
    await (await caches.open(C.page)).put(JOUR, copie);
  }

  /** Copie de Ma journée encore servable (moins de AGE_MAX_MS), sinon null. */
  async function copieJour() {
    const c = await caches.open(C.page);
    const hit = await c.match(JOUR, { ignoreVary: true });
    if (!hit) return null;
    const le = Number(hit.headers.get(ENTETE_GARDE) || 0);
    if (!le || Date.now() - le > AGE_MAX_MS) return null;
    return hit;
  }

  /** Après une réponse réseau de /m/jour : effacer (redirection) ou garder (vraie page, sans paramètre). */
  function apresReseauJour(e, r, pur) {
    if (redirige(r)) e.waitUntil(effacer());
    else if (pur && bonneCopie(r)) e.waitUntil(garderCopie(r.clone()).catch(() => {}));
  }

  async function pageJour(e, req, pur) {
    const reseau = fetch(req).then((r) => {
      apresReseauJour(e, r, pur);
      return r;
    });
    reseau.catch(() => {}); // l'échec est traité plus bas (copie) : pas de rejet « non traité » pendant la lecture du cache
    const copie = await copieJour();
    if (!copie) return reseau;
    let minuterie;
    const delai = new Promise((res) => {
      minuterie = setTimeout(() => res(null), DELAI_RESEAU_MS);
    });
    try {
      const r = await Promise.race([reseau, delai]);
      if (r) return r;
      // Réseau muet (chantier, une barre) : la copie tout de suite ; la réponse, si elle arrive, met la copie à jour.
      e.waitUntil(reseau.catch(() => {}));
      return copie;
    } catch (_) {
      return copie;
    } finally {
      clearTimeout(minuterie);
    }
  }

  /** Page « Pas de réseau » : aucune donnée, aucun script. */
  function pageSansReseau() {
    const html =
      '<!doctype html><html lang="fr-CA"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
      "<title>Pas de réseau</title><style>body{font-family:system-ui,sans-serif;margin:0;padding:24px;background:#0e0c0d;color:#f5f5f4}" +
      "main{max-width:28rem;margin:0 auto}a{display:block;margin-top:12px;padding:14px;border:1px solid #57534e;border-radius:8px;color:inherit;text-decoration:none;text-align:center;font-weight:600}</style></head>" +
      "<body><main><h1>Pas de réseau</h1><p>Cette page s'ouvrira au retour du signal. Ce que tu as déjà fait reste gardé sur le téléphone et partira tout seul.</p>" +
      '<a href="' + JOUR + '">Ma journée (dernière copie)</a><a href="/m/urgence">En cas d\'urgence</a><a href="">Réessayer</a></main></body></html>';
    return new Response(html, { status: 503, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
  }

  async function pageAutre(req) {
    try {
      return await fetch(req);
    } catch (_) {
      return pageSansReseau();
    }
  }

  /** « / » ou « /dashboard » hors ligne : comme /sw-terrain.js, puis Ma journée. */
  async function depart(req) {
    try {
      return await fetch(req);
    } catch (err) {
      if (await caches.match("/terrain", { ignoreVary: true })) return Response.redirect(absolu("/terrain"), 302);
      if (await copieJour()) return Response.redirect(absolu(JOUR), 302);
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

  function demandeParM(req) {
    try {
      return estPageM(new URL(req.referrer).pathname);
    } catch (_) {
      return false;
    }
  }

  /**
   * Message « m:garder » (envoyé par /m/jour au premier passage, avant que le service worker ne contrôle la page) :
   * - autre personne que celle de la copie → tout est effacé d'abord ;
   * - garde /m/jour si la copie manque (ou vient d'être effacée) et les fichiers statiques déjà chargés par la page.
   */
  async function garder(d) {
    const utilisateur = typeof d.utilisateur === "string" ? d.utilisateur.slice(0, 64) : "";
    if (!utilisateur) return;
    const avant = await (await caches.open(C.page)).match(CLE_UTILISATEUR);
    const ancien = avant ? await avant.text() : null;
    if (ancien !== null && ancien !== utilisateur) await effacer();
    const cache = await caches.open(C.page);
    await cache.put(CLE_UTILISATEUR, new Response(utilisateur, { headers: { "content-type": "text/plain" } }));
    if (ancien !== utilisateur || !(await cache.match(JOUR, { ignoreVary: true }))) {
      try {
        const r = await fetch(JOUR, { credentials: "include", cache: "no-store" });
        if (redirige(r)) {
          await effacer();
          return;
        }
        if (bonneCopie(r)) await garderCopie(r);
      } catch (_) {
        /* hors ligne : rien à faire */
      }
    }
    const st = await caches.open(C.statique);
    for (const u of (Array.isArray(d.statiques) ? d.statiques : []).slice(0, 200)) {
      try {
        const url = new URL(u, self.location.origin);
        if (url.origin !== self.location.origin || !url.pathname.startsWith("/_next/static/")) continue;
        if (await st.match(url.href, { ignoreVary: true })) continue;
        const r = await fetch(url.href, { credentials: "same-origin" });
        if (r.ok && r.status === 200) await st.put(url.href, r);
      } catch (_) {
        /* fichier manquant : ignoré */
      }
    }
  }

  self.addEventListener("message", (e) => {
    const d = e.data;
    if (!d) return;
    if (d.type === "m:garder") e.waitUntil(garder(d).catch(() => {}));
    else if (d.type === "m:effacer") e.waitUntil(effacer());
  });

  self.addEventListener("fetch", (e) => {
    const req = e.request;
    if (req.method !== "GET") return; // POST (actions serveur, envois de la file) : jamais touchés
    let url;
    try {
      url = new URL(req.url);
    } catch (_) {
      return;
    }
    if (url.origin !== self.location.origin) return;
    const p = url.pathname;
    if (p.startsWith("/api/")) return;
    if (req.headers.get("RSC") || req.headers.get("Next-Router-Prefetch") || req.headers.get("Next-Action") || url.searchParams.has("_rsc")) return;
    if (req.mode === "navigate") {
      if (p === JOUR) return e.respondWith(pageJour(e, req, !url.search));
      if (estPageM(p)) return e.respondWith(pageAutre(req));
      // En ligne, « / » et « /dashboard » restent à /sw-terrain.js (un seul respondWith par requête).
      if ((p === "/" || p === "/dashboard") && self.navigator && self.navigator.onLine === false) return e.respondWith(depart(req));
      return;
    }
    if (p.startsWith("/_next/static/") && demandeParM(req)) return e.respondWith(statique(req));
  });
})();
