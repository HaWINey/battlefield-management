"use client";

import { useEffect } from "react";

/**
 * Relevé OUVRABLE SANS RÉSEAU (plan § 11) : à poser sur la page du croquis et sur /fiches/ruban.
 * Le service worker du CRM (/sw-chat.js, portée « / ») importe /sw-releve.js (public/sw-releve.js, une ligne à ajouter dans sw-chat.js). On l'inscrit s'il
 * manque, puis on lui demande de garder la page courante ET les fichiers /_next/static/ qu'elle a déjà chargés
 * (premier passage, avant que le service worker ne contrôle la page). Même recette que m/urgence/hors-ligne.tsx.
 */
export function GarderReleve() {
  useEffect(() => {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    let annule = false;
    (async () => {
      try {
        let reg = await navigator.serviceWorker.getRegistration("/");
        if (!reg) reg = await navigator.serviceWorker.register("/sw-chat.js", { scope: "/" });
        const pret = await navigator.serviceWorker.ready;
        if (annule) return;
        const statiques = performance
          .getEntriesByType("resource")
          .map((e) => e.name)
          .filter((u) => {
            try {
              const url = new URL(u);
              return url.origin === location.origin && url.pathname.startsWith("/_next/static/");
            } catch {
              return false;
            }
          });
        (pret.active ?? reg.active)?.postMessage({ type: "releve:garder", page: location.pathname, statiques });
      } catch {
        /* sans service worker : la page marche en ligne comme avant */
      }
    })();
    return () => {
      annule = true;
    };
  }, []);
  return null;
}
