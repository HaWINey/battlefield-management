/*
 * Plan 18 (docs/plan/18-porte-a-porte.md §9, T4.1) — partie « terrain » du service worker, IMPORTÉE par /sw-chat.js
 * (importScripts) : un seul service worker à la portée « / », celui du chat (notifications) garde son rôle.
 * Rien ici ne touche une requête qui n'est pas du terrain : les autres pages du CRM passent au réseau comme avant.
 *
 * Caches (préfixe « pap-terrain- », effacés à la déconnexion) :
 * - page   : la page /terrain (réseau d'abord, cache si hors ligne) ; « / » et « /dashboard » hors ligne → /terrain
 *            si la page du terrain est en cache (l'appli installée s'ouvre sur l'adresse de départ du manifeste).
 * - statique : fichiers /_next/static/ demandés par la page /terrain (noms à empreinte : cache d'abord).
 * - tuiles : /api/pap/tuiles/region.pmtiles par REQUÊTES RANGE. La Cache API refuse les réponses 206 : chaque plage
 *            est gardée sous une clé « URL + ?plage=bytes=a-b » en réponse 200 (en-têtes Content-Range et ETag
 *            gardés à part), et rendue en 206 à la demande. pmtiles demande toujours les mêmes plages pour une même
 *            tuile (en-tête 0-16383, répertoires, tuile) : la clé par plage retombe juste. L'en-tête (plage 0-…) passe
 *            par le réseau d'abord : un ETag changé (nouveau fichier de tuiles) vide le cache des tuiles. Une requête
 *            « cache: reload » (pmtiles après un ETag différent) va au réseau.
 * - polices : glyphes /api/pap/tuiles/polices/ (cache d'abord).
 * - photos : photos réduites « Près d'ici » /api/pap/photos/<id> (cache d'abord, 300 au plus).
 * Les données (portes, fiche, journée) ne passent PAS par ici : la journée est gardée par la page dans IndexedDB.
 */
(function () {
  const V = "v1";
  const C = {
    page: "pap-terrain-page-" + V,
    statique: "pap-terrain-statique-" + V,
    tuiles: "pap-terrain-tuiles-" + V,
    polices: "pap-terrain-polices-" + V,
    photos: "pap-terrain-photos-" + V,
  };
  const ACTUELS = Object.values(C);
  const MAX = { tuiles: 6000, statique: 400, photos: 300, polices: 200 };
  const TUILES = "/api/pap/tuiles/region.pmtiles";
  const CLE_ETAG = "/__pap-terrain/etag-tuiles";

  self.addEventListener("activate", (e) => {
    e.waitUntil(
      caches.keys().then((noms) => Promise.all(noms.filter((n) => n.startsWith("pap-terrain-") && !ACTUELS.includes(n)).map((n) => caches.delete(n)))),
    );
  });

  async function borner(nom, max) {
    const c = await caches.open(nom);
    const cles = await c.keys();
    if (cles.length > max) await Promise.all(cles.slice(0, cles.length - max).map((k) => c.delete(k)));
  }

  /** Efface les données du terrain gardées par la page (journée, préférences) — la file d'envoi reste (aucune perte). */
  function effacerJournee() {
    return new Promise((resolve) => {
      try {
        const r = indexedDB.open("pap-terrain", 1);
        r.onupgradeneeded = () => r.result.createObjectStore("kv");
        r.onerror = () => resolve();
        r.onsuccess = () => {
          const db = r.result;
          try {
            const tx = db.transaction("kv", "readwrite");
            ["journee", "compteurs", "prefs", "fiches"].forEach((k) => tx.objectStore("kv").delete(k));
            tx.oncomplete = tx.onerror = () => { db.close(); resolve(); };
          } catch (_) { db.close(); resolve(); }
        };
      } catch (_) { resolve(); }
    });
  }

  async function effacerCaches() {
    const noms = await caches.keys();
    await Promise.all(noms.filter((n) => n.startsWith("pap-terrain-")).map((n) => caches.delete(n)));
  }

  self.addEventListener("message", (e) => {
    if (e.data && e.data.type === "pap-terrain:effacer") e.waitUntil(Promise.all([effacerCaches(), effacerJournee()]));
  });

  async function pageTerrain(req) {
    const cache = await caches.open(C.page);
    try {
      const r = await fetch(req);
      const chemin = new URL(r.url).pathname;
      if (r.ok && !r.redirected && (chemin === "/terrain" || chemin.startsWith("/terrain/"))) await cache.put("/terrain", r.clone());
      return r;
    } catch (err) {
      const hit = await cache.match("/terrain");
      if (hit) return hit;
      throw err;
    }
  }

  async function departHorsLigne(req) {
    try {
      const r = await fetch(req);
      // Déconnexion (retour à /login) : la journée et les caches du terrain sont effacés (plan 18 §8, Loi 25).
      if (new URL(r.url).pathname === "/login") await Promise.all([effacerCaches(), effacerJournee()]);
      return r;
    } catch (err) {
      const hit = await (await caches.open(C.page)).match("/terrain");
      if (hit) return Response.redirect("/terrain", 302);
      throw err;
    }
  }

  async function cacheDabord(req, nom, max) {
    const cache = await caches.open(nom);
    const hit = await cache.match(req, { ignoreVary: true });
    if (hit) return hit;
    const r = await fetch(req);
    if (r.ok && r.status === 200) {
      await cache.put(req, r.clone());
      if (Math.random() < 0.05) borner(nom, max);
    }
    return r;
  }

  function en206(hit) {
    const h = new Headers();
    ["content-type", "etag", "cache-control"].forEach((k) => { const v = hit.headers.get(k); if (v) h.set(k, v); });
    h.set("content-range", hit.headers.get("x-content-range") || "");
    h.set("content-length", hit.headers.get("content-length") || "");
    h.set("accept-ranges", "bytes");
    return new Response(hit.body, { status: 206, headers: h });
  }

  async function tuile(req) {
    const range = req.headers.get("range");
    if (!range) return fetch(req);
    const cache = await caches.open(C.tuiles);
    const cle = TUILES + "?plage=" + encodeURIComponent(range);
    const entete = /^bytes=0-/.test(range);
    const forcer = req.cache === "reload" || req.cache === "no-store";
    if (!entete && !forcer) {
      const hit = await cache.match(cle);
      if (hit) return en206(hit);
    }
    let r;
    try {
      r = await fetch(req);
    } catch (err) {
      const hit = await cache.match(cle);
      if (hit) return en206(hit);
      throw err;
    }
    if (r.status === 206) {
      const etag = r.headers.get("etag") || "";
      if (entete) {
        const avant = await cache.match(CLE_ETAG);
        const ancien = avant ? await avant.text() : null;
        if (ancien !== null && ancien !== etag) {
          // Nouveau fichier de tuiles : toutes les plages gardées sont périmées.
          const cles = await cache.keys();
          await Promise.all(cles.map((k) => cache.delete(k)));
        }
        await cache.put(CLE_ETAG, new Response(etag));
      }
      const corps = await r.clone().arrayBuffer();
      const h = new Headers({ "content-type": r.headers.get("content-type") || "application/octet-stream", "content-length": String(corps.byteLength), "x-content-range": r.headers.get("content-range") || "" });
      if (etag) h.set("etag", etag);
      const cc = r.headers.get("cache-control");
      if (cc) h.set("cache-control", cc);
      await cache.put(cle, new Response(corps, { status: 200, headers: h }));
      if (Math.random() < 0.02) borner(C.tuiles, MAX.tuiles);
    }
    return r;
  }

  function demandeParLeTerrain(req) {
    try {
      const p = new URL(req.referrer).pathname;
      return p === "/terrain" || p.startsWith("/terrain/") || p.startsWith("/_next/static/");
    } catch (_) {
      return false;
    }
  }

  self.addEventListener("fetch", (e) => {
    const req = e.request;
    if (req.method !== "GET") return;
    const url = new URL(req.url);
    if (url.origin !== self.location.origin) return;
    const p = url.pathname;
    if (req.mode === "navigate") {
      if (p === "/terrain" || p.startsWith("/terrain/")) return e.respondWith(pageTerrain(req));
      if (p === "/" || p === "/dashboard" || p === "/login") return e.respondWith(departHorsLigne(req));
      return;
    }
    if (p === TUILES) return e.respondWith(tuile(req));
    if (p.startsWith("/api/pap/tuiles/polices/")) return e.respondWith(cacheDabord(req, C.polices, MAX.polices));
    if (p.startsWith("/api/pap/photos/")) return e.respondWith(cacheDabord(req, C.photos, MAX.photos));
    if (p.startsWith("/_next/static/") && demandeParLeTerrain(req)) return e.respondWith(cacheDabord(req, C.statique, MAX.statique));
  });
})();
