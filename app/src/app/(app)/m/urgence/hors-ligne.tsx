"use client";

import { useEffect } from "react";

/**
 * Page « En cas d'urgence » et rapport d'accident LISIBLES HORS CONNEXION (étape c, 2026-12-11).
 * Le service worker du CRM (/sw-chat.js, portée « / ») n'est inscrit que par le chat (notifications) et l'appli
 * porte-à-porte : on l'inscrit ici s'il manque, puis on lui demande de garder la page courante ET les fichiers
 * /_next/static/ qu'elle a déjà chargés (public/sw-urgence.js). Au prochain trou de réseau, la page s'ouvre quand même.
 */
export function GarderHorsLigne() {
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
        (pret.active ?? reg.active)?.postMessage({ type: "urgence:garder", page: location.pathname, statiques });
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
